import {
  getActiveDbLabel,
  getReadPool,
  getWritePool,
  sql,
  targetAllowsWrites,
} from "@/lib/db/pool";
import {
  mostamariBankFilename,
  writeMostamariArmaghanBankFile,
} from "@/lib/lab/mostamari-bank-export";
import {
  countMostamariOpsPayList,
  marhaleForMostamariTrId,
  queryMostamariOpsPayListPage,
  type MostamariOpsPayListFilters,
} from "@/lib/lab/mostamari-ops-list";
import { MOSTAMARI_OPS_LIST_COLS } from "@/lib/mostamari/ops-list-cols";
import { defaultLabBankFile, labExecProc } from "@/lib/lab/writes";
import {
  draftProcName,
  isCalcDraftEnabled,
  mostamariDraftHasRows,
  mostamariLiveHasRows,
  resolveMostamariPayTable,
} from "@/lib/lab/calc-draft";
import { defaultMostamariTxnTitle } from "@/lib/format";
import {
  countActiveMostamariHolds,
  getActiveMostamariHoldKeySet,
  isRowHeld,
  listMostamariPayHolds,
} from "@/lib/lab/mostamari-pay-hold";
import {
  getMostamariType,
  inferMostamariType,
  type MostamariTypeId,
} from "@/lib/mostamari/types";
import { assertSqlProc, type AllowedSqlProc } from "@/lib/worker/whitelist";
import {
  findAllowlistEntry,
  normalizeLoginId,
} from "@/lib/auth/users";

function requireLab() {
  if (!targetAllowsWrites()) {
    throw new Error(
      `Write/EXEC مستمری روی «${getActiveDbLabel()}» مجاز نیست — lab یا تولید (155) با دسترسی نوشتن`,
    );
  }
}

function clampPage(page: number) {
  return Math.max(1, Number(page) || 1);
}
function clampPageSize(pageSize: number, fallback = 10) {
  return Math.min(50, Math.max(5, Number(pageSize) || fallback));
}

async function resolveRegistrarUserId(username: string | null | undefined) {
  const raw = normalizeLoginId(username || "");
  if (!raw) return null;
  const entry = findAllowlistEntry(raw);
  // Prefer explicit HQ mapping, then panel login, then common set/setad variants.
  const candidates = Array.from(
    new Set(
      [
        entry?.hqUserId,
        raw,
        raw.startsWith("setad") ? raw.replace(/^setad/i, "set") : null,
        raw.startsWith("set") && !raw.startsWith("setad")
          ? `setad${raw.slice(3)}`
          : null,
        raw.replace(/^setad/i, "").replace(/^set/i, ""),
      ]
        .filter(Boolean)
        .map((s) => String(s).trim())
        .filter(Boolean),
    ),
  );
  const pool = await getReadPool();
  for (const uid of candidates) {
    const req = pool.request();
    req.input("uid", sql.NVarChar, uid);
    const rs = await req.query(`
      SELECT TOP 1 ID FROM dbo.[User]
      WHERE LOWER(LTRIM(RTRIM(UserID))) = LOWER(@uid)
    `);
    const id = Number(rs.recordset[0]?.ID);
    if (Number.isFinite(id) && id > 0) return id;
  }
  return null;
}

/**
 * Header for a PayedTransaction.
 * Avoid COUNT_BIG(PayedContinusPayment) by default — it times out after Calculate* on lab.
 * Use hasPayed (EXISTS) unless opts.countRows is true.
 */
export async function getMostamariTransaction(
  trId: number,
  opts?: { countRows?: boolean },
) {
  if (!Number.isFinite(trId) || trId <= 0) throw new Error("TransactionId نامعتبر");
  const pool = await getReadPool();
  const req = pool.request();
  req.timeout = 60_000;
  req.input("id", sql.Int, trId);
  const payTable = await resolveMostamariPayTable(trId);
  const countExpr = opts?.countRows
    ? `ISNULL((
        SELECT COUNT_BIG(*) FROM ${payTable} p WITH (NOLOCK)
        WHERE p.TransactionId = t.Id
      ), 0)`
    : `CASE WHEN EXISTS (
        SELECT 1 FROM ${payTable} p WITH (NOLOCK)
        WHERE p.TransactionId = t.Id
      ) THEN 1 ELSE 0 END`;
  const rs = await req.query(`
    SELECT
      t.Id, t.Title, t.RegistrationDate, t.RelatedTo, t.UserRegistrarId, t.Description,
      t.Ky, t.Year, t.AcceptorUserId, t.AcceptanceDateTime,
      t.ListToken, t.FileName, t.ExportToken,
      ru.UserID AS Registrar,
      ${countExpr} AS payedRows
    FROM dbo.PayedTransaction t WITH (NOLOCK)
    LEFT JOIN dbo.[User] ru ON ru.ID = t.UserRegistrarId
    WHERE t.Id = @id
  `);
  const row = rs.recordset[0];
  if (!row) {
    throw new Error(
      "تراکنش مستمری در PayedTransaction یافت نشد — هدف دیتابیس (آزمایشی/155/157) را بررسی کنید",
    );
  }
  const ky = row.Ky != null ? String(row.Ky) : null;
  const title = (row.Title as string | null) || null;
  const description = (row.Description as string | null) || null;
  const inferred = inferMostamariType({ ky, title, description });
  const payedRows = Number(row.payedRows || 0);
  const registrationDate =
    (row.RegistrationDate as string | Date | null) || null;
  const relatedTo = (row.RelatedTo as string | Date | null) || null;
  /** Where current readable pay rows live — not the global PAYDISK_CALC_DRAFT flag. */
  const paySource: "live" | "draft" | "none" =
    payedRows <= 0
      ? "none"
      : payTable.includes("_Draft")
        ? "draft"
        : "live";
  return {
    ok: true as const,
    header: {
      Id: Number(row.Id),
      Title: title,
      RegistrationDate: registrationDate,
      RelatedTo: relatedTo,
      UserRegistrarId: row.UserRegistrarId != null ? Number(row.UserRegistrarId) : null,
      Registrar: (row.Registrar as string | null) || null,
      Description: description,
      Ky: ky,
      Year: row.Year != null ? String(row.Year) : null,
      AcceptorUserId: row.AcceptorUserId != null ? Number(row.AcceptorUserId) : null,
      AcceptanceDateTime: (row.AcceptanceDateTime as string | null) || null,
      ListToken: (row.ListToken as string | null) || null,
      FileName: (row.FileName as string | null) || null,
      ExportToken: (row.ExportToken as string | null) || null,
      payedRows,
      /** When countRows=false, payedRows is 0|1 presence only */
      payedRowsExact: !!opts?.countRows,
      paySource,
      payTable,
      typeId: inferred?.id || null,
      typeTitleFa: inferred?.titleFa || null,
      typeInferredFrom: ky
        ? ("ky" as const)
        : inferred
          ? ("title" as const)
          : null,
      approved: !!(row.AcceptorUserId || row.AcceptanceDateTime || row.Year),
      /** Period month from Year column when set (e.g. 140506). */
      yearMonth: row.Year != null ? String(row.Year).replace(/\D/g, "").slice(0, 6) : null,
    },
  };
}

/** INSERT PayedTransaction (lab). */
export async function labCreateMostamariTransaction(opts: {
  title: string;
  date: string; // YYYY-MM-DD
  username?: string | null;
  description?: string | null;
  typeId?: MostamariTypeId | null;
}) {
  requireLab();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(opts.date)) {
    throw new Error("تاریخ باید به صورت YYYY-MM-DD باشد");
  }
  const type = opts.typeId ? getMostamariType(opts.typeId) : null;
  // Legacy Title style: «مستمری 5 آبان 1405» — rewrite bare type labels.
  const rawTitle = opts.title.trim();
  const autoTitle = defaultMostamariTxnTitle(
    type?.shortFa || rawTitle || "مستمری",
    opts.date,
  );
  const title =
    !rawTitle ||
    rawTitle === type?.shortFa ||
    rawTitle === "مستمری سازمان"
      ? autoTitle
      : rawTitle;
  if (!title) throw new Error("عنوان تراکنش لازم است");
  const registrarId = await resolveRegistrarUserId(opts.username);
  if (!registrarId) {
    throw new Error(
      "کاربر ثبت‌کننده در dbo.[User] یافت نشد — با همان UserID لاگین کنید",
    );
  }
  const description = (
    opts.description?.trim() ||
    type?.titleFa ||
    title
  ).slice(0, 500);
  const pool = await getWritePool();
  const started = Date.now();
  const req = pool.request();
  req.input("title", sql.NVarChar, title.slice(0, 100));
  req.input("date", sql.NVarChar, opts.date);
  req.input("desc", sql.NVarChar, description);
  req.input("uid", sql.BigInt, registrarId);

  // RelatedTo = دورهٔ پرداخت (NOT NULL date) — همان تاریخ تعریف تراکنش
  const result = await req.query(`
    INSERT INTO dbo.PayedTransaction (
      Title, RegistrationDate, UserRegistrarId, Description, RelatedTo,
      Ky, Year, AcceptorUserId, AcceptanceDateTime
    )
    OUTPUT INSERTED.Id, INSERTED.Title, INSERTED.RegistrationDate, INSERTED.RelatedTo
    VALUES (
      @title, CAST(@date AS date), @uid, @desc, CAST(@date AS date),
      NULL, NULL, NULL, NULL
    )
  `);
  const row = result.recordset[0];
  if (!row) throw new Error("ثبت تراکنش مستمری ناموفق");
  return {
    ok: true as const,
    action: "create" as const,
    trId: Number(row.Id),
    title: row.Title as string,
    date: row.RegistrationDate as string,
    typeId: type?.id || null,
    ms: Date.now() - started,
    message: `تراکنش مستمری #${row.Id} ثبت شد`,
  };
}

/** Supply filter for Calculate* / dry-run — matches draft SPs. */
function mostamariSupplySql(typeId: MostamariTypeId): string {
  switch (typeId) {
    case "mst-hadafmandi":
      return `(1,2,3,4,5,6,7,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31,32,33,34,35,36,38)`;
    case "mst-emdad":
      return `(8)`;
    case "mst-hagh-spinal":
      return `(37)`;
    case "mst-hagh-family":
      return `(40)`;
    case "mst-negahdari-bio":
      return `(51)`;
    case "mst-negahdari-jad":
      return `(52)`;
    case "mst-negahdari-jaygozin":
      return `(53)`;
    case "mst-made27":
      return `(39)`;
    case "mst-lavazem":
      return `(41)`;
    case "mst-hagh-hessi":
      return `(43)`;
    case "mst-hagh-otism":
      return `(54)`;
    case "mst-base":
    default:
      return `(1,2,3,4,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31,32,33,34,35,36,38)`;
  }
}

/**
 * Read-only: what Calculate*_Draft would insert now vs current live rows.
 * Used when live already written — calculate is allowed, writing Draft is not.
 */
export async function labDryRunMostamariCalc(
  trId: number,
  typeId: MostamariTypeId,
) {
  requireLab();
  const type = getMostamariType(typeId);
  if (!type) throw new Error("نوع مستمری نامعتبر");
  const supply = mostamariSupplySql(typeId);
  const pool = await getReadPool();
  const started = Date.now();
  const wouldRs = await pool.request().query(`
    SELECT COUNT_BIG(*) AS cnt,
           SUM(CONVERT(bigint, Money)) AS moneySum
    FROM dbo.ContinusPayment WITH (NOLOCK)
    WHERE ContinusPaymentSupplyLocationId IN ${supply}
  `);
  const liveRs = await pool.request().input("id", sql.Int, trId).query(`
    SELECT COUNT_BIG(*) AS cnt,
           SUM(CONVERT(bigint, Money)) AS moneySum
    FROM dbo.PayedContinusPayment WITH (NOLOCK)
    WHERE TransactionId = @id
  `);
  const wouldCnt = Number(wouldRs.recordset[0]?.cnt || 0);
  const wouldSum =
    wouldRs.recordset[0]?.moneySum == null
      ? null
      : Number(wouldRs.recordset[0].moneySum);
  const liveCnt = Number(liveRs.recordset[0]?.cnt || 0);
  const liveSum =
    liveRs.recordset[0]?.moneySum == null
      ? null
      : Number(liveRs.recordset[0].moneySum);
  const match =
    wouldCnt === liveCnt &&
    (wouldSum == null && liveSum == null
      ? true
      : Number(wouldSum) === Number(liveSum));
  const ms = Date.now() - started;
  const fmt = (n: number | null) =>
    n == null || !Number.isFinite(n) ? "—" : n.toLocaleString("en-US");
  return {
    ok: true as const,
    action: "calculate" as const,
    dryRun: true as const,
    wrote: false as const,
    typeId: type.id,
    ky: type.ky,
    draft: true as const,
    paySource: "live" as const,
    proc: `${type.proc}_Draft`,
    payedRows: liveCnt > 0 ? 1 : 0,
    wouldRows: wouldCnt,
    liveRows: liveCnt,
    wouldMoneySum: wouldSum,
    liveMoneySum: liveSum,
    match,
    ms,
    rowsAffected: 0,
    message: match
      ? `محاسبه انجام شد: ${fmt(wouldCnt)} ردیف (با نتیجهٔ فعلی یکسان است).`
      : `محاسبه انجام شد: ${fmt(wouldCnt)} ردیف / مبلغ ${fmt(wouldSum)} — نتیجهٔ فعلی ${fmt(liveCnt)} ردیف / ${fmt(liveSum)}.`,
  };
}

/** EXEC Calculate* (or *_Draft when PAYDISK_CALC_DRAFT=true). */
export async function labCalculateMostamari(trId: number, typeId: MostamariTypeId) {
  requireLab();
  const type = getMostamariType(typeId);
  if (!type) throw new Error("نوع مستمری نامعتبر");
  // Live already written → allow calculate as dry-run only (no Draft INSERT).
  if (isCalcDraftEnabled() && (await mostamariLiveHasRows(trId))) {
    return labDryRunMostamariCalc(trId, typeId);
  }
  // Draft mode: clear this TrId's draft rows before calc so insert is clean
  // (TransactionId in draft = registered PayedTransaction.Id, not a new sequence).
  if (isCalcDraftEnabled()) {
    try {
      await labExecProc("ClearMostamariDraft", { trId });
    } catch {
      /* empty / missing SP — Calculate*_Draft also deletes by TrId */
    }
  }
  const proc = draftProcName(type.proc) as AllowedSqlProc;
  const exec = await labExecProc(proc, { trId });
  const draft = isCalcDraftEnabled();
  // After a successful draft SP, trust write — avoid extra EXISTS/resolve round-trips
  // that compete with post-insert IO on ~1.5M rows.
  let hasPayed = 1;
  let paySource: "live" | "draft" | "none" = draft ? "draft" : "live";
  try {
    if (draft) {
      const ok = await mostamariDraftHasRows(trId);
      hasPayed = ok ? 1 : 0;
      paySource = ok ? "draft" : "none";
    } else {
      const after = await getMostamariTransaction(trId, { countRows: false });
      hasPayed = after.header.payedRows > 0 ? 1 : 0;
      paySource = after.header.paySource;
    }
  } catch {
    hasPayed = -1;
  }
  return {
    ...exec,
    action: "calculate" as const,
    dryRun: false as const,
    wrote: true as const,
    typeId: type.id,
    ky: type.ky,
    draft,
    paySource,
    proc,
    payedRows: hasPayed > 0 ? 1 : 0,
    message:
      hasPayed > 0
        ? `${proc} finished in ${Math.round(exec.ms / 1000)}s — ${paySource} rows ready (Report step)`
        : hasPayed < 0
          ? `${proc} finished — could not verify rows yet; open Report`
          : `${proc} finished but no pay rows found yet`,
  };
}

/** Ops-doc IBN duplicate check (read-only, any DB) — fast HAVING, capped. */
export async function mostamariIbnDuplicates(limit = 50) {
  const pool = await getReadPool();
  const top = Math.min(100, Math.max(1, limit));
  const req = pool.request();
  req.timeout = 45_000;
  const rs = await req.query(`
    SELECT TOP (${top})
      AccountNumber,
      COUNT_BIG(*) AS dupCount
    FROM dbo.IBN_AccountNumber WITH (NOLOCK)
    GROUP BY AccountNumber
    HAVING COUNT_BIG(*) > 1
    ORDER BY COUNT_BIG(*) DESC, AccountNumber
  `);
  const rows = rs.recordset as Record<string, unknown>[];
  return {
    ok: true as const,
    columns: rows[0] ? Object.keys(rows[0]) : ["AccountNumber", "dupCount"],
    rows,
    total: rows.length,
    checked: true,
    message:
      rows.length > 0
        ? `${rows.length.toLocaleString("fa-IR")} حساب تکراری در نمونه — قبل از پرداخت رفع کنید`
        : "حساب تکراری یافت نشد",
  };
}

const FAMILY_LABELS_FA: Record<number, string> = {
  1: "یک نفره",
  2: "دونفره",
  3: "سه نفره",
  4: "چهار نفره",
  5: "پنج نفره و بیشتر",
};

function familyBucketFromCount(n: number) {
  if (!Number.isFinite(n) || n <= 1) return 1;
  if (n === 2) return 2;
  if (n === 3) return 3;
  if (n === 4) return 4;
  return 5;
}

/**
 * One row per Money (ops Excel shape). Prefer FamilyCount on pay rows, then
 * definition Cost. If two Money values share a label (stale def / mixed years),
 * fall back to ascending Money rank so هر مبلغ یک بعد خانوار یکتا دارد.
 */
function buildFamilyMoneyReport(
  moneyRows: Array<{ cnt: number; Money: number; FamilyCount?: number }>,
  costToFamily: Map<number, number>,
) {
  const sorted = [...moneyRows].sort(
    (a, b) => Number(a.Money) - Number(b.Money),
  );

  const bySource = sorted.map((r) => {
    const Money = Number(r.Money) || 0;
    const cnt = Number(r.cnt) || 0;
    const fromRow =
      r.FamilyCount != null && Number.isFinite(Number(r.FamilyCount))
        ? Number(r.FamilyCount)
        : null;
    const fromDef = costToFamily.get(Money);
    let familyBucket: number | null = null;
    if (fromRow != null) familyBucket = familyBucketFromCount(fromRow);
    else if (fromDef != null) familyBucket = familyBucketFromCount(fromDef);
    return { Money, cnt, familyBucket, totalMoney: cnt * Money };
  });

  const buckets = bySource.map((r) => r.familyBucket);
  const hasGap = buckets.some((b) => b == null);
  const hasDup =
    !hasGap &&
    new Set(buckets.filter((b): b is number => b != null)).size !==
      buckets.length;
  const useRank = hasGap || hasDup;

  return bySource.map((r, i) => {
    const familyBucket = useRank
      ? Math.min(5, i + 1)
      : (r.familyBucket as number);
    return {
      familyBucket,
      familyLabel:
        FAMILY_LABELS_FA[familyBucket] ||
        `سایر (${r.Money.toLocaleString("fa-IR")})`,
      cnt: r.cnt,
      Money: r.Money,
      totalMoney: r.totalMoney,
    };
  });
}

/**
 * Money report (ops «گزارش مستمری»).
 * Default = light GROUP BY Money on PayedContinusPayment only (fast, Excel shape).
 * `includeAlive` adds Person.IsDead=0 filter (ops count script — slower on ~1.5M rows).
 */
export async function mostamariReview(
  trId: number,
  opts?: {
    page?: number;
    pageSize?: number;
    /** IsDead=0 money groups (slower — Person join). */
    includeAlive?: boolean;
    /** Include paged person sample (slower). */
    includeSample?: boolean;
  },
) {
  const pool = await getReadPool();
  const header = await getMostamariTransaction(trId, { countRows: false });
  const page = clampPage(opts?.page ?? 1);
  const pageSize = clampPageSize(opts?.pageSize ?? 10, 10);
  const offset = (page - 1) * pageSize;
  const includeAlive = !!opts?.includeAlive;
  const includeSample = !!opts?.includeSample;

  const payTable = await resolveMostamariPayTable(trId);
  const histReq = pool.request();
  histReq.timeout = 90_000;
  histReq.input("id", sql.Int, trId);
  // FamilyCount via MAX() — calc copies it from ContinusPayment; one Money → one size.
  const hist = await histReq.query(`
    SELECT COUNT_BIG(*) AS cnt, Money, MAX(FamilyCount) AS FamilyCount
    FROM ${payTable} WITH (NOLOCK)
    WHERE TransactionId = @id
    GROUP BY Money
    ORDER BY Money ASC
  `);

  let aliveHistogram: Array<{
    cnt: number;
    Money: number;
    FamilyCount?: number;
  }> = [];
  if (includeAlive) {
    const aliveReq = pool.request();
    aliveReq.timeout = 120_000;
    aliveReq.input("id", sql.Int, trId);
    // Ops count script shape: GROUP BY money (+ IsDead=0); FamilyCount for labels.
    const alive = await aliveReq.query(`
      SELECT COUNT_BIG(*) AS cnt, r.Money, MAX(r.FamilyCount) AS FamilyCount
      FROM ${payTable} AS r WITH (NOLOCK)
      INNER JOIN dbo.Person AS p WITH (NOLOCK)
        ON p.ID = r.PersonId AND p.IsDead = 0
      WHERE r.TransactionId = @id
      GROUP BY r.Money
      ORDER BY r.Money ASC
    `);
    aliveHistogram = alive.recordset as Array<{
      cnt: number;
      Money: number;
      FamilyCount?: number;
    }>;
  }

  let sampleRows: Record<string, unknown>[] = [];
  if (includeSample) {
    const sampleReq = pool.request();
    sampleReq.timeout = 60_000;
    sampleReq.input("id", sql.Int, trId);
    sampleReq.input("offset", sql.Int, offset);
    sampleReq.input("pageSize", sql.Int, pageSize);
    const sample = await sampleReq.query(`
      SELECT
        p.Id, p.PersonId, p.AccountNumber, p.Money, p.FamilyCount, p.SupplyLocationId,
        Person.NID, Person.FirstName, Person.LastName,
        Center.CenterTitle, City.CityTitle, Province.ProvinceTitle,
        LTRIM(RTRIM(i.IBN)) AS ibn
      FROM ${payTable} AS p WITH (NOLOCK)
      INNER JOIN dbo.Person WITH (NOLOCK) ON p.PersonId = Person.ID
      INNER JOIN dbo.Center WITH (NOLOCK) ON p.CenterRegistrarId = Center.CenterId
      INNER JOIN dbo.City WITH (NOLOCK) ON Center.CityID = City.CityId
      INNER JOIN dbo.Province WITH (NOLOCK) ON City.ProvinceId = Province.ProvinceId
      LEFT OUTER JOIN dbo.IBN_AccountNumber AS i WITH (NOLOCK)
        ON LTRIM(RTRIM(p.AccountNumber)) = LTRIM(RTRIM(i.AccountNumber))
      WHERE p.TransactionId = @id
      ORDER BY p.Id DESC
      OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY
    `);
    sampleRows = sample.recordset as Record<string, unknown>[];
  }

  /** Tiny lookup: Cost → FamilyCount for Excel «بعد خانوار» labels. */
  const costToFamily = new Map<number, number>();
  try {
    const defReq = pool.request();
    defReq.timeout = 15_000;
    const defRs = await defReq.query(`
      SELECT FamilyCount, Cost
      FROM dbo.ContinusPaymentDefenition WITH (NOLOCK)
    `);
    for (const row of defRs.recordset as Array<{
      FamilyCount: number;
      Cost: number;
    }>) {
      const cost = Number(row.Cost);
      const fc = Number(row.FamilyCount);
      if (!Number.isFinite(cost) || !Number.isFinite(fc)) continue;
      const prev = costToFamily.get(cost);
      if (prev == null || fc < prev) costToFamily.set(cost, fc);
    }
  } catch {
    /* definition table missing on some peers — rank fallback still works */
  }

  const moneyHistogram = hist.recordset as Array<{
    cnt: number;
    Money: number;
    FamilyCount?: number;
  }>;
  const reportSource =
    includeAlive && aliveHistogram.length ? aliveHistogram : moneyHistogram;
  const familyMoneyReport = buildFamilyMoneyReport(reportSource, costToFamily);
  const familyAliveTotal = familyMoneyReport.reduce((a, r) => a + r.cnt, 0);
  const familyMoneyGrandTotal = familyMoneyReport.reduce(
    (a, r) => a + r.totalMoney,
    0,
  );

  const total = moneyHistogram.reduce((a, r) => a + Number(r.cnt || 0), 0);
  const totalPages = Math.max(1, Math.ceil(Math.max(total, 1) / pageSize) || 1);
  const ready = total > 0 || header.header.payedRows > 0;
  return {
    ok: true as const,
    trId,
    header: { ...header.header, payedRows: total || header.header.payedRows },
    moneyHistogram,
    aliveHistogram,
    familyMoneyReport,
    familyAliveTotal,
    familyMoneyGrandTotal,
    familyReportAliveOnly: includeAlive,
    sampleRows,
    page,
    pageSize,
    total,
    totalPages,
    readyToApprove: ready,
    message: ready
      ? `${total.toLocaleString("fa-IR")} ردیف محاسبه‌شده`
      : "هنوز ردیف محاسبه‌ای نیست — ابتدا محاسبه را اجرا کنید",
  };
}

/**
 * Lightweight progress probe while Calculate* runs.
 * Short timeout — if COUNT is slow, return rows=null (UI falls back to time-based %).
 */
export async function mostamariCalcProgress(trId: number) {
  if (!Number.isFinite(trId) || trId <= 0) throw new Error("TransactionId نامعتبر");
  const pool = await getReadPool();
  const req = pool.request();
  req.timeout = 5_000;
  req.input("id", sql.Int, trId);
  try {
    // Do NOT COUNT the draft/live pay table while INSERT runs — that slows the write.
    // Read status text only (Calculate*_Draft sets «پیش‌نویس آماده =N»).
    const rs = await req.query(`
      SELECT Description
      FROM dbo.PayedTransaction WITH (NOLOCK)
      WHERE Id = @id
    `);
    const desc = String(rs.recordset[0]?.Description || "");
    const m = desc.match(/آماده\s*=\s*([\d\s]+)/);
    const rows =
      m && m[1]
        ? Number(String(m[1]).replace(/\s/g, ""))
        : null;
    return {
      ok: true as const,
      trId,
      rows: rows != null && Number.isFinite(rows) ? rows : null,
      timedOut: false as const,
      description: desc || null,
    };
  } catch {
    return {
      ok: true as const,
      trId,
      rows: null as number | null,
      timedOut: true as const,
    };
  }
}

/**
 * Exact row count for a pay list (can be slow on large lab tables).
 * Kept separate from paging so «بارگذاری لیست» is not blocked by COUNT_BIG.
 */
export async function mostamariPaymentListCount(trId: number) {
  if (!Number.isFinite(trId) || trId <= 0) throw new Error("TransactionId نامعتبر");
  const total = await countMostamariOpsPayList(trId, "all");
  return {
    ok: true as const,
    trId,
    total,
    message:
      total > 0
        ? `${total.toLocaleString("fa-IR")} ردیف پرداخت`
        : "ردیفی برای این تراکنش نیست",
  };
}

/**
 * Ops «تهیه لیست مستمری بگیران» — paged preview for step 6.
 * Column aliases match the ops Excel SELECT (NIDMadadjo, sheba, Marhale, …).
 */
export async function mostamariPaymentList(
  trId: number,
  opts?: {
    page?: number;
    pageSize?: number;
    q?: string | null;
    /** all = annotate holds; pay = exclude holds; hold = only held rows */
    payScope?: "all" | "pay" | "hold";
    filters?: MostamariOpsPayListFilters | null;
  },
) {
  if (!Number.isFinite(trId) || trId <= 0) throw new Error("TransactionId نامعتبر");
  const page = clampPage(opts?.page ?? 1);
  const pageSize = clampPageSize(opts?.pageSize ?? 10, 10);
  const offset = (page - 1) * pageSize;
  const payScope = opts?.payScope || "all";
  const q = (opts?.q || "").trim() || null;
  const filters = opts?.filters || null;
  const marhale = await marhaleForMostamariTrId(trId);

  // App-DB ODBC can hang — never block pay-list on holds.
  const holdKeys = await Promise.race([
    getActiveMostamariHoldKeySet(trId).catch(() => new Set<string>()),
    new Promise<Set<string>>((resolve) =>
      setTimeout(() => resolve(new Set()), 1500),
    ),
  ]);
  const holdCount = holdKeys.size;

  if (payScope === "hold") {
    const holdQ =
      q ||
      filters?.nid ||
      filters?.firstName ||
      filters?.lastName ||
      filters?.personId ||
      undefined;
    const held = await listMostamariPayHolds({
      trId,
      status: "pending",
      page: 1,
      pageSize: 500,
      q: holdQ ? String(holdQ).trim() : undefined,
    });
    let mapped = held.rows.map((h) => ({
      NIDMadadjo: h.nid,
      FirstName: h.firstName,
      LastName: h.lastName,
      AccountNumber: h.accountNumber,
      Money: h.money,
      PersonId: h.personId,
      madadjotype: h.supplyLocationId,
      payStatus: "hold" as const,
      holdReason: h.reason,
      holdId: h.id,
    }));
    // Apply remaining column filters in-memory (hold store has a subset of cols).
    const like = (hay: unknown, needle: string | null | undefined) => {
      const n = (needle || "").trim();
      if (!n) return true;
      return String(hay ?? "")
        .toLowerCase()
        .includes(n.toLowerCase());
    };
    mapped = mapped.filter(
      (r) =>
        like(r.NIDMadadjo, filters?.nid) &&
        like(r.FirstName, filters?.firstName) &&
        like(r.LastName, filters?.lastName) &&
        like(r.AccountNumber, filters?.accountNumber) &&
        like(r.Money, filters?.money) &&
        like(r.PersonId, filters?.personId) &&
        like(r.madadjotype, filters?.madadjotype) &&
        like(r.NIDMadadjo, filters?.receiverNid),
    );
    const total = mapped.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize) || 1);
    const rows = mapped.slice(offset, offset + pageSize);
    return {
      ok: true as const,
      trId,
      page,
      pageSize,
      hasMore: page < totalPages,
      totalExact: true as const,
      total,
      totalPages,
      columns: [...MOSTAMARI_OPS_LIST_COLS, "payStatus"],
      rows,
      marhale,
      listSource: "hold-store",
      ibnSource: null,
      holdCount,
      payScope,
      q,
      filters,
      message:
        total > 0
          ? `${total.toLocaleString("fa-IR")} نفر در لیست عدم‌پرداخت / برگشتی`
          : "کسی در لیست برگشتی این تراکنش نیست",
    };
  }

  const excludeHoldKeys = payScope === "pay" ? holdKeys : null;
  const { rows: fetched, listSource, ibnSource } =
    await queryMostamariOpsPayListPage({
      trId,
      offset,
      fetchN: pageSize + 1,
      marhale,
      ibnScope: "all",
      q,
      filters,
      excludeHoldKeys,
    });

  const hasMore = fetched.length > pageSize;
  const sliced = hasMore ? fetched.slice(0, pageSize) : fetched;
  const rows = sliced.map((r) => ({
    ...r,
    payStatus: isRowHeld(holdKeys, r.PersonId, r.AccountNumber)
      ? ("hold" as const)
      : ("pay" as const),
  }));
  const totalPages = hasMore ? page + 1 : Math.max(1, page);
  const minKnown = offset + rows.length;

  return {
    ok: true as const,
    trId,
    page,
    pageSize,
    hasMore,
    totalExact: false as const,
    total: minKnown,
    totalPages,
    columns: [...MOSTAMARI_OPS_LIST_COLS, "payStatus"],
    rows,
    marhale,
    listSource,
    ibnSource,
    holdCount:
      holdCount ||
      (await countActiveMostamariHolds(trId).catch(() => 0)),
    payScope,
    q,
    filters,
    message:
      rows.length > 0
        ? `صفحه ${page.toLocaleString("fa-IR")} — ${rows.length.toLocaleString("fa-IR")} ردیف`
        : page > 1
          ? "صفحه خالی است"
          : "ردیفی برای این تراکنش نیست — ابتدا محاسبه را انجام دهید",
  };
}

/** Read-only: people in A not in B (ops pair-sync preview). */
export async function mostamariPairDiff(
  trId: number,
  peerTrId: number,
  limit = 30,
) {
  if (!Number.isFinite(trId) || trId <= 0 || !Number.isFinite(peerTrId) || peerTrId <= 0) {
    throw new Error("Both transaction ids are required");
  }
  if (trId === peerTrId) throw new Error("Pair ids must differ");
  const top = Math.min(100, Math.max(5, limit));
  const pool = await getReadPool();
  const tableA = await resolveMostamariPayTable(trId);
  const tableB = await resolveMostamariPayTable(peerTrId);

  const onlyA = await pool
    .request()
    .input("a", sql.Int, trId)
    .input("b", sql.Int, peerTrId)
    .query(`
      SELECT TOP (${top})
        p.Id, p.PersonId, p.Money, p.FamilyCount, p.TransactionId, Person.NID
      FROM ${tableA} AS p WITH (NOLOCK)
      INNER JOIN dbo.Person WITH (NOLOCK) ON p.PersonId = Person.ID
      WHERE p.TransactionId = @a
        AND p.PersonId NOT IN (
          SELECT PersonId FROM ${tableB} WITH (NOLOCK)
          WHERE TransactionId = @b
        )
      ORDER BY p.Id DESC
    `);

  const onlyB = await pool
    .request()
    .input("a", sql.Int, trId)
    .input("b", sql.Int, peerTrId)
    .query(`
      SELECT TOP (${top})
        p.Id, p.PersonId, p.Money, p.FamilyCount, p.TransactionId, Person.NID
      FROM ${tableB} AS p WITH (NOLOCK)
      INNER JOIN dbo.Person WITH (NOLOCK) ON p.PersonId = Person.ID
      WHERE p.TransactionId = @b
        AND p.PersonId NOT IN (
          SELECT PersonId FROM ${tableA} WITH (NOLOCK)
          WHERE TransactionId = @a
        )
      ORDER BY p.Id DESC
    `);

  const moneyMismatch = await pool
    .request()
    .input("a", sql.Int, trId)
    .input("b", sql.Int, peerTrId)
    .query(`
      SELECT TOP (${top})
        pa.PersonId, Person.NID, pa.Money AS MoneyA, pb.Money AS MoneyB,
        pa.Id AS IdA, pb.Id AS IdB
      FROM ${tableA} AS pa WITH (NOLOCK)
      INNER JOIN ${tableB} AS pb WITH (NOLOCK)
        ON pa.PersonId = pb.PersonId
      INNER JOIN dbo.Person WITH (NOLOCK) ON pa.PersonId = Person.ID
      WHERE pa.TransactionId = @a AND pb.TransactionId = @b
        AND pa.Money <> pb.Money
      ORDER BY Person.NID
    `);

  const onlyARows = onlyA.recordset as Record<string, unknown>[];
  const onlyBRows = onlyB.recordset as Record<string, unknown>[];
  const mismatchRows = moneyMismatch.recordset as Record<string, unknown>[];

  return {
    ok: true as const,
    trId,
    peerTrId,
    onlyInTrId: onlyARows,
    onlyInPeer: onlyBRows,
    moneyMismatch: mismatchRows,
    summary: {
      onlyInTrIdSample: onlyARows.length,
      onlyInPeerSample: onlyBRows.length,
      moneyMismatchSample: mismatchRows.length,
    },
    message:
      onlyARows.length || onlyBRows.length || mismatchRows.length
        ? `Diffs found (samples) — A∖B=${onlyARows.length}, B∖A=${onlyBRows.length}, money≠=${mismatchRows.length}. Bulk DELETE is manual/lab after hours.`
        : "No sample diffs in TOP N — lists look aligned (verify full counts offline).",
    deleteNote:
      "Ops DELETE templates stay outside the wizard. Align after business hours to reduce race with live register/approve.",
  };
}

/**
 * Sample rows missing Sheba vs dbo.IBN_AccountNumber_Calculate (ShebaNumber).
 * - After calc: draft/live PayedContinusPayment for @trId
 * - Before calc (Sayah step): ContinusPayment for the type’s supply list
 */
export async function mostamariMissingIbn(
  trId: number,
  limit = 40,
  typeId?: MostamariTypeId | null,
) {
  if (!Number.isFinite(trId) || trId <= 0) throw new Error("TransactionId invalid");
  const top = Math.min(100, Math.max(5, limit));
  const pool = await getReadPool();
  const hasPay =
    (await mostamariLiveHasRows(trId)) || (await mostamariDraftHasRows(trId));

  /** Missing / empty ShebaNumber on Calculate (or no Calculate row). */
  const shebaMissingOnJoin = `
    (
      i.AccountNumber IS NULL
      OR i.ShebaNumber IS NULL
      OR LTRIM(RTRIM(i.ShebaNumber)) = N''
      OR LOWER(LTRIM(RTRIM(i.ShebaNumber))) = N'null'
    )
  `;

  const req = pool.request();
  req.timeout = 90_000;
  req.input("id", sql.Int, trId);

  let source: "pay" | "continus" = "pay";
  let rs;

  if (hasPay) {
    const payTable = await resolveMostamariPayTable(trId);
    rs = await req.query(`
      SELECT TOP (${top})
        p.PersonId,
        Person.NID AS NIDMadadjo,
        LTRIM(RTRIM(cp.ReceiverNID)) AS ReceiverNID,
        p.AccountNumber,
        p.Money,
        Person.FirstName,
        Person.LastName,
        Center.CenterTitle,
        Province.ProvinceTitle
      FROM ${payTable} AS p WITH (NOLOCK)
      INNER JOIN dbo.Person WITH (NOLOCK) ON p.PersonId = Person.ID
      LEFT JOIN dbo.ContinusPayment AS cp WITH (NOLOCK)
        ON cp.PersonId = p.PersonId
       AND cp.ContinusPaymentSupplyLocationId = p.SupplyLocationId
      INNER JOIN dbo.Center WITH (NOLOCK) ON p.CenterRegistrarId = Center.CenterId
      INNER JOIN dbo.City WITH (NOLOCK) ON Center.CityID = City.CityId
      INNER JOIN dbo.Province WITH (NOLOCK) ON City.ProvinceId = Province.ProvinceId
      LEFT JOIN dbo.IBN_AccountNumber_Calculate AS i WITH (NOLOCK)
        ON LTRIM(RTRIM(i.AccountNumber)) = LTRIM(RTRIM(p.AccountNumber))
      WHERE p.TransactionId = @id
        AND ${shebaMissingOnJoin}
      ORDER BY p.Id DESC
    `);
  } else {
    source = "continus";
    let resolvedType = typeId || null;
    if (!resolvedType) {
      const gate = await getMostamariTransaction(trId, { countRows: false });
      resolvedType = (gate.header.typeId as MostamariTypeId | null) || "mst-base";
    }
    const supply = mostamariSupplySql(resolvedType);
    // Cap scan: recent ContinusPayment rows for this supply, then filter missing sheba.
    rs = await req.query(`
      ;WITH cand AS (
        SELECT TOP (2500)
          cp.PersonId,
          cp.ReceiverNID,
          cp.AccountNumber,
          cp.Money,
          cp.ContinusPaymentId
        FROM dbo.ContinusPayment AS cp WITH (NOLOCK)
        WHERE cp.ContinusPaymentSupplyLocationId IN ${supply}
          AND cp.AccountNumber IS NOT NULL
          AND LTRIM(RTRIM(cp.AccountNumber)) <> N''
        ORDER BY cp.ContinusPaymentId DESC
      )
      SELECT TOP (${top})
        cand.PersonId,
        Person.NID AS NIDMadadjo,
        LTRIM(RTRIM(cand.ReceiverNID)) AS ReceiverNID,
        cand.AccountNumber,
        cand.Money,
        Person.FirstName,
        Person.LastName,
        CAST(NULL AS nvarchar(200)) AS CenterTitle,
        CAST(NULL AS nvarchar(200)) AS ProvinceTitle
      FROM cand
      INNER JOIN dbo.Person WITH (NOLOCK) ON cand.PersonId = Person.ID
      LEFT JOIN dbo.IBN_AccountNumber_Calculate AS i WITH (NOLOCK)
        ON LTRIM(RTRIM(i.AccountNumber)) = LTRIM(RTRIM(cand.AccountNumber))
      WHERE ${shebaMissingOnJoin}
      ORDER BY cand.ContinusPaymentId DESC
    `);
  }

  const rows = rs.recordset as Record<string, unknown>[];
  return {
    ok: true as const,
    trId,
    rows,
    totalSample: rows.length,
    columns: rows[0] ? Object.keys(rows[0]) : [],
    ibnTable: "dbo.IBN_AccountNumber_Calculate",
    source,
    message:
      rows.length > 0
        ? `${rows.length.toLocaleString("fa-IR")} ردیف فاقد شبا (IBN_AccountNumber_Calculate)${
            source === "continus" ? " — قبل از محاسبه از ContinusPayment" : ""
          }`
        : source === "continus"
          ? "در نمونهٔ ContinusPayment فاقد شبا نیست (IBN_AccountNumber_Calculate)"
          : "در این نمونه فاقد شبا نیست (IBN_AccountNumber_Calculate)",
    chunkNote: null,
  };
}

/**
 * Build Armaghan bank diskette for مستمری (same as dbo.Export):
 * 1) write fixed-width file to Diskette UNC + SET FileName
 * 2) fallback EXEC dbo.Export @name, @transactionId
 */
export async function labExportMostamariBank(trId: number, fileName?: string) {
  requireLab();
  if (!Number.isFinite(trId) || trId <= 0) throw new Error("TransactionId نامعتبر");
  const name =
    (fileName && fileName.trim()) ||
    mostamariBankFilename(trId) ||
    defaultLabBankFile(trId);
  const started = Date.now();
  const errors: string[] = [];

  try {
    const written = await writeMostamariArmaghanBankFile(trId, name);
    const pool = await getWritePool();
    const req = pool.request();
    req.input("id", sql.Int, trId);
    req.input("name", sql.NVarChar(100), name.slice(0, 100));
    await req.query(`
      UPDATE dbo.PayedTransaction
      SET FileName = @name
      WHERE Id = @id
    `);
    return {
      ok: true as const,
      action: "bank_export" as const,
      trId,
      fileName: name,
      uncPath: written.uncPath,
      bytes: written.bytes,
      via: "unc" as const,
      ms: Date.now() - started,
      message: `دیسکت بانک ارمغان نوشته شد — FileName=${name}`,
    };
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err));
  }

  // dbo.Export ignores IsNotPaid — only safe when there are no برگشتی rows.
  const holdCount = await countActiveMostamariHolds(trId).catch(() => 0);
  if (holdCount > 0) {
    throw new Error(
      `ساخت دیسکت بانک ناموفق (UNC: ${errors[0] || "—"}).\n` +
        `dbo.Export استفاده نشد چون ${holdCount.toLocaleString("fa-IR")} ردیف IsNotPaid=1 دارد و SP فلگ را رعایت نمی‌کند.`,
    );
  }

  try {
    assertSqlProc("Export");
    await labExecProc("Export", { trId });
    // labExecProc uses defaultLabBankFile — read FileName back
    const after = await getMostamariTransaction(trId, { countRows: false });
    const fn = after.header.FileName || defaultLabBankFile(trId);
    return {
      ok: true as const,
      action: "bank_export" as const,
      trId,
      fileName: fn,
      uncPath: null as string | null,
      bytes: null as number | null,
      via: "sp" as const,
      ms: Date.now() - started,
      message: `دیسکت بانک با dbo.Export ساخته شد — FileName=${fn}`,
      warnings: errors,
    };
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err));
  }

  throw new Error(
    `ساخت دیسکت بانک ناموفق:\n۱) UNC: ${errors[0] || "—"}\n۲) dbo.Export: ${errors[1] || "—"}`,
  );
}

/**
 * Approve / confirm paid mostamari (ops doc):
 * SET Ky, Year (YYYYMM), AcceptorUserId, AcceptanceDateTime
 * Cancelled: only Ky=CANCELLED.
 */
const promoteInflight = new Set<number>();

async function markMostamariPromoteRunning(trId: number) {
  const pool = await getWritePool();
  const req = pool.request();
  req.timeout = 15_000;
  req.input("id", sql.Int, trId);
  await req.query(`
    UPDATE dbo.PayedTransaction
    SET Description = N'در حال ارتقا پیش‌نویس… ' + CONVERT(nvarchar(30), GETDATE(), 120)
    WHERE Id = @id
  `);
}

async function applyMostamariKyYear(opts: {
  trId: number;
  ky: string;
  yearMonth: string;
  username?: string | null;
}) {
  const registrarId = await resolveRegistrarUserId(opts.username);
  const pool = await getWritePool();
  const req = pool.request();
  req.timeout = 30_000;
  req.input("id", sql.Int, opts.trId);
  req.input("ky", sql.NVarChar, opts.ky);
  req.input("year", sql.NVarChar, opts.yearMonth);
  req.input("acceptor", sql.Int, registrarId);
  await req.query(`
    UPDATE dbo.PayedTransaction
    SET Ky = @ky,
        Year = @year,
        AcceptorUserId = ISNULL(@acceptor, UserRegistrarId),
        AcceptanceDateTime = ISNULL(RegistrationDate, GETDATE())
    WHERE Id = @id
  `);
}

/**
 * Heavy promote (~1.5M INSERT) runs in background so the HTTP approve
 * returns in seconds. UI polls approve-progress until Ky is set.
 */
function scheduleMostamariPromoteAndKy(opts: {
  trId: number;
  ky: string;
  yearMonth: string;
  username?: string | null;
}) {
  const trId = opts.trId;
  if (promoteInflight.has(trId)) return;
  promoteInflight.add(trId);
  setImmediate(() => {
    void (async () => {
      const started = Date.now();
      try {
        await labExecProc("PromoteMostamariDraft", {
          trId,
          syncIt: false,
        });
        await applyMostamariKyYear(opts);
        scheduleMostamariItReceiverNidNewSync(trId);
        console.info(
          `[promote bg] trId=${trId} OK ms=${Date.now() - started}`,
        );
      } catch (err) {
        console.error(
          `[promote bg] trId=${trId} FAILED after ${Date.now() - started}ms`,
          err instanceof Error ? err.message : err,
        );
        try {
          const pool = await getWritePool();
          const req = pool.request();
          req.timeout = 15_000;
          req.input("id", sql.Int, trId);
          req.input(
            "msg",
            sql.NVarChar(450),
            `خطا در ارتقا پیش‌نویس: ${err instanceof Error ? err.message : String(err)}`.slice(
              0,
              400,
            ),
          );
          await req.query(`
            UPDATE dbo.PayedTransaction
            SET Description = @msg
            WHERE Id = @id
          `);
        } catch {
          /* best-effort */
        }
      } finally {
        promoteInflight.delete(trId);
      }
    })();
  });
}

/** Poll while background promote runs — Description / Ky / live presence only (no COUNT). */
export async function mostamariApproveProgress(trId: number) {
  if (!Number.isFinite(trId) || trId <= 0) throw new Error("TransactionId نامعتبر");
  const pool = await getReadPool();
  const req = pool.request();
  req.timeout = 8_000;
  req.input("id", sql.Int, trId);
  const rs = await req.query(`
    SELECT
      t.Ky,
      t.Year,
      t.Description,
      t.AcceptanceDateTime,
      CASE WHEN EXISTS (
        SELECT 1 FROM dbo.PayedContinusPayment WITH (NOLOCK)
        WHERE TransactionId = @id
      ) THEN 1 ELSE 0 END AS hasLive
    FROM dbo.PayedTransaction AS t WITH (NOLOCK)
    WHERE t.Id = @id
  `);
  const row = rs.recordset[0];
  if (!row) throw new Error("تراکنش یافت نشد");
  const desc = String(row.Description || "");
  const ky = row.Ky != null ? String(row.Ky) : null;
  const approved = !!(
    (ky && ky !== "CANCELLED" && row.Year) ||
    row.AcceptanceDateTime
  );
  const failed = /خطا در ارتقا/.test(desc);
  const donePromote =
    /تایید\/ارتقا پیش‌نویس\s*=/.test(desc) || Number(row.hasLive) === 1;
  const promoting =
    !approved &&
    !failed &&
    (promoteInflight.has(trId) || /در حال ارتقا/.test(desc));
  const m = desc.match(/ارتقا پیش‌نویس\s*=\s*([\d\s]+)/);
  const promotedRows =
    m && m[1] ? Number(String(m[1]).replace(/\s/g, "")) : null;
  return {
    ok: true as const,
    trId,
    approved,
    promoting,
    failed,
    donePromote,
    hasLive: Number(row.hasLive) === 1,
    ky,
    yearMonth: row.Year != null ? String(row.Year) : null,
    promotedRows:
      promotedRows != null && Number.isFinite(promotedRows) ? promotedRows : null,
    description: desc || null,
    inflight: promoteInflight.has(trId),
  };
}

export async function labApproveMostamari(opts: {
  trId: number;
  typeId: MostamariTypeId | "cancelled";
  yearMonth: string; // YYYYMM e.g. 140401
  username?: string | null;
  cancelled?: boolean;
}) {
  requireLab();
  const trId = opts.trId;
  if (!Number.isFinite(trId) || trId <= 0) throw new Error("TransactionId نامعتبر");

  const cancelled = !!opts.cancelled || opts.typeId === "cancelled";
  const type = cancelled ? null : getMostamariType(opts.typeId as MostamariTypeId);
  if (!cancelled && !type) throw new Error("نوع مستمری نامعتبر");

  const yearMonth = String(opts.yearMonth || "").trim();
  if (!cancelled && !/^\d{6}$/.test(yearMonth)) {
    throw new Error("سال/ماه باید به صورت YYYYMM باشد (مثال ۱۴۰۴۰۱ → 140401)");
  }

  let existingBankFile: string | null = null;
  const started = Date.now();
  if (!cancelled) {
    const gate = await getMostamariTransaction(trId, { countRows: false });
    if (gate.header.payedRows <= 0) {
      throw new Error("Cannot approve — no pay rows (draft or live) for this TrId");
    }
    existingBankFile = gate.header.FileName || null;

    // Already approved — idempotent.
    if (gate.header.approved) {
      return {
        ok: true as const,
        action: "approve" as const,
        trId,
        ky: gate.header.Ky || type!.ky,
        yearMonth: gate.header.Year || yearMonth,
        fileName: existingBankFile,
        bankVia: existingBankFile ? ("reuse" as const) : null,
        promoted: false,
        promoting: false as const,
        itSync: "skip" as const,
        ms: Date.now() - started,
        message: `قبلا تایید شده — Ky=${gate.header.Ky || type!.ky}`,
        bankWarning: null as string | null,
      };
    }

    // Promote only when draft exists and live is still empty (first approve).
    // Heavy INSERT runs in background so the HTTP call returns quickly.
    if (isCalcDraftEnabled() && (await mostamariDraftHasRows(trId))) {
      const liveAlready = await mostamariLiveHasRows(trId);
      if (!liveAlready) {
        if (promoteInflight.has(trId)) {
          return {
            ok: true as const,
            action: "approve" as const,
            trId,
            ky: type!.ky,
            yearMonth,
            fileName: existingBankFile,
            bankVia: existingBankFile ? ("reuse" as const) : null,
            promoted: false,
            promoting: true as const,
            itSync: "pending" as const,
            ms: Date.now() - started,
            message: `ارتقا پیش‌نویس #${trId} از قبل در حال اجراست — منتظر بمانید`,
            bankWarning: null as string | null,
          };
        }
        await markMostamariPromoteRunning(trId);
        scheduleMostamariPromoteAndKy({
          trId,
          ky: type!.ky,
          yearMonth,
          username: opts.username,
        });
        return {
          ok: true as const,
          action: "approve" as const,
          trId,
          ky: type!.ky,
          yearMonth,
          fileName: existingBankFile,
          bankVia: existingBankFile ? ("reuse" as const) : null,
          promoted: false,
          promoting: true as const,
          itSync: "pending" as const,
          ms: Date.now() - started,
          message: `ارتقا پیش‌نویس (~۱٫۶ میلیون ردیف) در پس‌زمینه شروع شد — پیشرفت را ببینید`,
          bankWarning: null as string | null,
        };
      }
    }
  } else if (isCalcDraftEnabled()) {
    try {
      await labExecProc("ClearMostamariDraft", { trId });
    } catch {
      /* draft table may be empty */
    }
  }

  const pool = await getWritePool();
  const req = pool.request();
  req.input("id", sql.Int, trId);

  if (cancelled) {
    req.input("ky", sql.NVarChar, "CANCELLED");
    await req.query(`
      UPDATE dbo.PayedTransaction
      SET Ky = @ky,
          Year = NULL,
          AcceptorUserId = NULL,
          AcceptanceDateTime = NULL
      WHERE Id = @id
    `);
    return {
      ok: true as const,
      action: "cancel" as const,
      trId,
      ky: "CANCELLED",
      ms: Date.now() - started,
      message: `تراکنش #${trId} با Ky=CANCELLED علامت خورد`,
    };
  }

  // Live already present (or draft off) — Ky/Year only (seconds).
  await applyMostamariKyYear({
    trId,
    ky: type!.ky,
    yearMonth,
    username: opts.username,
  });

  scheduleMostamariItReceiverNidNewSync(trId);

  // Diskette is downloaded to the operator’s PC on the bank-prep step — never written to Armaghan UNC here.
  return {
    ok: true as const,
    action: "approve" as const,
    trId,
    ky: type!.ky,
    yearMonth,
    fileName: existingBankFile,
    bankVia: existingBankFile ? ("reuse" as const) : null,
    promoted: false,
    promoting: false as const,
    itSync: "background" as const,
    ms: Date.now() - started,
    message: `تایید شد — Ky=${type!.ky} · Year=${yearMonth}`,
    bankWarning: null as string | null,
  };
}

/** Same supply filter the old Calculate / Promote IT sync used. */
const IT_RECEIVER_SUPPLY_IDS = [
  1, 2, 3, 4, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25,
  26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 38,
  /* نگهداری فرزندان تحت سرپرستی */
  51, 52, 53,
];

const itSyncInflight = new Set<number>();

function isItSyncBackgroundEnabled() {
  const v = (process.env.PAYDISK_IT_SYNC_BACKGROUND || "true").trim().toLowerCase();
  return v !== "false" && v !== "0" && v !== "off" && v !== "no";
}

/**
 * Prefer IT.dbo.tbl_PayedContinusPayment_ReceiverNID_New (confirmed on 155).
 * Falls back to the legacy table if _New is missing.
 */
export async function syncMostamariItReceiverNidNew(trId: number) {
  if (!Number.isFinite(trId) || trId <= 0) return { ok: false as const, rows: 0 };
  const pool = await getWritePool();
  const probe = pool.request();
  probe.timeout = 30_000;
  const exists = await probe.query(`
    SELECT
      CASE WHEN OBJECT_ID(N'IT.dbo.tbl_PayedContinusPayment_ReceiverNID_New', N'U') IS NOT NULL
        THEN 1 ELSE 0 END AS has_new,
      CASE WHEN OBJECT_ID(N'IT.dbo.tbl_PayedContinusPayment_ReceiverNID', N'U') IS NOT NULL
        THEN 1 ELSE 0 END AS has_old
  `);
  const hasNew = Number(exists.recordset[0]?.has_new) === 1;
  const hasOld = Number(exists.recordset[0]?.has_old) === 1;
  if (!hasNew && !hasOld) {
    return { ok: false as const, rows: 0, table: null as string | null };
  }
  const table = hasNew
    ? "IT.dbo.tbl_PayedContinusPayment_ReceiverNID_New"
    : "IT.dbo.tbl_PayedContinusPayment_ReceiverNID";

  const req = pool.request();
  req.timeout = 30 * 60 * 1000;
  req.input("trId", sql.BigInt, trId);
  // Dynamic table name is constrained to the two known literals above.
  const result = await req.query(`
    DECLARE @itSupply TABLE (SupplyLocationId bigint PRIMARY KEY);
    INSERT INTO @itSupply (SupplyLocationId) VALUES
      ${IT_RECEIVER_SUPPLY_IDS.map((id) => `(${id})`).join(",")};

    DELETE FROM ${table} WHERE TransactionId = @trId;

    INSERT INTO ${table} (
      Id, PersonId, FamilyCount, SupplyLocationId, BankId, AccountNumber, Money,
      TransactionId, Date, CenterRegistrarId, ContinusPaymentId, EndDate,
      AcceptorUserId, IsActive, RegistrationReasonId, IntroducerId, ReceiverNID,
      ReceiverTitle, StartDate, RegistrarUserId, RegistrationDate
    )
    SELECT
      PCP.Id, PCP.PersonId, PCP.FamilyCount, PCP.SupplyLocationId, PCP.BankId,
      PCP.AccountNumber, PCP.Money, PCP.TransactionId, PCP.Date, PCP.CenterRegistrarId,
      CP.ContinusPaymentId, CP.EndDate, CP.AcceptorUserId, CP.IsActive,
      CP.RegistrationReasonId, CP.IntroducerId,
      /* ReceiverNID = صاحب حساب; fall back to Person.NID (CID) only when empty */
      COALESCE(NULLIF(LTRIM(RTRIM(CP.ReceiverNID)), N''), CAST(P.NID AS char(10))),
      COALESCE(
        NULLIF(LTRIM(RTRIM(CP.ReceiverTitle)), N''),
        LEFT(LTRIM(RTRIM(ISNULL(P.FirstName, N'') + N' ' + ISNULL(P.LastName, N''))), 50)
      ),
      CP.StartDate, CP.RegistrarUserId, CP.RegistrationDate
    FROM dbo.PayedContinusPayment AS PCP WITH (NOLOCK)
    INNER JOIN dbo.ContinusPayment AS CP WITH (NOLOCK)
      ON CP.PersonId = PCP.PersonId
     AND CP.ContinusPaymentSupplyLocationId = PCP.SupplyLocationId
    INNER JOIN dbo.Person AS P WITH (NOLOCK) ON P.ID = PCP.PersonId
    INNER JOIN @itSupply AS S ON S.SupplyLocationId = PCP.SupplyLocationId
    WHERE PCP.TransactionId = @trId;

    SELECT @@ROWCOUNT AS rows_inserted;
  `);
  const rows = Number(result.recordset?.[0]?.rows_inserted || 0);
  return { ok: true as const, rows, table };
}

/** Non-blocking IT sync after approve — does not delay the HTTP response. */
export function scheduleMostamariItReceiverNidNewSync(trId: number) {
  if (!isItSyncBackgroundEnabled()) return;
  if (!Number.isFinite(trId) || trId <= 0) return;
  if (itSyncInflight.has(trId)) return;
  itSyncInflight.add(trId);
  // Detach from the request turn so Next/Node can flush the HTTP response first.
  setImmediate(() => {
    void (async () => {
      const started = Date.now();
      try {
        const result = await syncMostamariItReceiverNidNew(trId);
        console.info(
          `[IT sync bg] trId=${trId} table=${result.table || "none"} rows=${result.rows} ms=${Date.now() - started}`,
        );
      } catch (err) {
        console.error(
          `[IT sync bg] trId=${trId} FAILED after ${Date.now() - started}ms`,
          err instanceof Error ? err.message : err,
        );
      } finally {
        itSyncInflight.delete(trId);
      }
    })();
  });
}
