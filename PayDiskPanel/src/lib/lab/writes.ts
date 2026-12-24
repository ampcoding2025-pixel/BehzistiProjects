import {
  getWritePool,
  getReadPool,
  getSchemaCaps,
  sql,
  LAB_CALC_REQUEST_TIMEOUT_MS,
  refreshLabPool,
  targetAllowsWrites,
  getActiveDbLabel,
} from "@/lib/db/pool";
import { assertSqlProc, type AllowedSqlProc } from "@/lib/worker/whitelist";
import {
  draftProcName,
  isCalcDraftEnabled,
  resolveYaranePayTable,
  yaraneDraftHasRows,
  yaraneLiveHasRows,
} from "@/lib/lab/calc-draft";
import {
  parseYaraneExportIbnScope,
  yaraneIbnScopeSql,
  YARANE_ARMAGHAN_LIST_COLS,
  YARANE_ARMAGHAN_LIST_SELECT,
} from "@/lib/lab/yarane-export";
import { buildYaraneCenterReport } from "@/lib/lab/yarane-center-report";
import {
  assertCalcNotStopped,
  calcWasStopped,
  clearCalcCancel,
  registerCalcCancel,
} from "@/lib/lab/calc-cancel";
import {
  countMultiSupplyCenters,
  countSavedMultiSupplyPersons,
  deleteSavedMultiSupplyPersons,
  moveSupply2MultiSupplyPersons,
  yaraneSupply2OverlapExcludeSql,
} from "@/lib/lab/persons-with-multiple-supply-id";

/** True when the active DB may create/calculate/mark list (lab or HQ writes). */
export async function labWritesEnabled() {
  const { ensureActiveTarget } = await import("@/lib/db/pool");
  return targetAllowsWrites(await ensureActiveTarget());
}

/**
 * When false, approve must not write Armaghan diskette / UNC and must not
 * surface «دیسکت بانک روی مسیر ارمغان نوشته نشد» after successful approve.
 * Default true so existing ops keep writing when unset.
 */
export function isArmaghanWriteEnabled() {
  const v = (process.env.PAYDISK_ARMAGHAN_WRITE || "true").trim().toLowerCase();
  return v !== "false" && v !== "0" && v !== "off" && v !== "no";
}

export type LabAction =
  | "calculate_yarane"
  | "mark_list"
  | "clear_list"
  | "mark_bank"
  | "clear_bank"
  | "exec_proc";

function requireLab() {
  if (!targetAllowsWrites()) {
    throw new Error(
      `Write/EXEC روی «${getActiveDbLabel()}» مجاز نیست — lab یا تولید (155) با دسترسی نوشتن`,
    );
  }
}

/**
 * Draft INSERT for one supply without wiping other supplies on the same TrId.
 * Matches CalculateMarakezYarane_Draft body (per-supply DELETE + INSERT).
 */
async function insertYaraneDraftSupply(trId: number, supplyLocationId: number) {
  const pool = await getWritePool();
  const req = pool.request();
  req.timeout = 600_000;
  req.input("id", sql.BigInt, trId);
  req.input("sid", sql.BigInt, supplyLocationId);
  return req.query(`
    DELETE FROM dbo.PayedMakeOvers_Draft
    WHERE TransactionId = @id
      AND MakeOverSupplyLocationId = @sid;

    INSERT INTO dbo.PayedMakeOvers_Draft (
      PersonId, UserRegistrarId, RegistrationDateTime,
      MakeOverSupplyLocationId, MakeOverActivityId, FromDate,
      CenterId, Detail, LocalSubsidy, UniverseSubsidy,
      IsNoName, IsSpecial, DefenitionId, Mosharekat,
      TransactionId, NewUniversalSubsidy, Ver, CenterAccount, BankId
    )
    SELECT
      MO.PersonId, MO.UserRegistrarId, MO.RegistrationDateTime,
      MO.MakeOverSupplyLocationId, MO.MakeOverActivityId, MO.FromDate,
      cntr.CenterId, ISNULL(MO.Detail, N''), MO.LocalSubsidy, MO.UniverseSubsidy,
      MO.IsNoName, MO.IsSpecial, MO.DefenitionId, MO.Mosharekat,
      @id, MO.UniverseSubsidy, 1, cntr.Account, cntr.BankId
    FROM dbo.MakeOver AS MO WITH (NOLOCK)
    INNER JOIN dbo.Center AS cntr WITH (NOLOCK) ON cntr.CenterId = MO.CenterId
    INNER JOIN dbo.Person AS Person WITH (NOLOCK) ON Person.ID = MO.PersonId
    WHERE MO.MakeOverSupplyLocationId = @sid
      AND Person.IsDead = 0;
  `);
}

/** EXEC CalculateMarakezYarane (_Draft when PAYDISK_CALC_DRAFT=true). Supports multi-supply. */
export async function labCalculateYarane(
  trId: number,
  supplyLocationId: number | number[],
) {
  requireLab();
  if (!Number.isFinite(trId) || trId <= 0) throw new Error("TransactionId نامعتبر");
  const { beginCalc } = await import("@/lib/lab/calc-cancel");
  beginCalc(trId);
  const supplyIds = [
    ...new Set(
      (Array.isArray(supplyLocationId)
        ? supplyLocationId
        : [supplyLocationId]
      )
        .map(Number)
        .filter((n) => Number.isFinite(n) && n > 0),
    ),
  ];
  if (!supplyIds.length) throw new Error("SupplyLocationId نامعتبر");
  const primarySupply = supplyIds[0]!;

  // Live already written → dry-run only (no Draft INSERT).
  if (isCalcDraftEnabled() && (await yaraneLiveHasRows(trId))) {
    await moveSupply2MultiSupplyPersons(trId);
    const pool = await getReadPool();
    const started = Date.now();
    const overlapPred = await yaraneSupply2OverlapExcludeSql(
      "dbo.PayedMakeOvers",
      "p",
    );
    const liveRs = await pool.request().input("id", sql.Int, trId).query(`
      SELECT COUNT(*) AS payedRows,
             COUNT(DISTINCT MakeOverSupplyLocationId) AS supplyCount
      FROM dbo.PayedMakeOvers AS p WITH (NOLOCK)
      WHERE p.TransactionId = @id
        ${overlapPred}
    `);
    const payedRows = Number(liveRs.recordset[0]?.payedRows || 0);
    const supplyCount = Number(liveRs.recordset[0]?.supplyCount || 0);
    return {
      ok: true as const,
      action: "calculate_yarane" as const,
      dryRun: true as const,
      wrote: false as const,
      proc: "CalculateMarakezYarane_Draft",
      draft: true as const,
      trId,
      supplyLocationId: primarySupply,
      supplyLocationIds: supplyIds,
      ms: Date.now() - started,
      rowsAffected: 0,
      payedRows,
      supplyCount,
      message: `محاسبه (بدون نوشتن): live از قبل ${payedRows.toLocaleString("fa-IR")} ردیف دارد — Draft نوشته نشد.`,
    };
  }

  const started = Date.now();
  let rowsAffected = 0;
  let proc: string;

  if (isCalcDraftEnabled()) {
    try {
      await labExecProc("ClearYaraneDraft", { trId });
    } catch {
      /* empty / missing SP */
    }
    // Multi (or single): per-supply draft insert so rows accumulate.
    for (const sid of supplyIds) {
      const rs = await insertYaraneDraftSupply(trId, sid);
      const ra = rs.rowsAffected;
      rowsAffected += Number(
        Array.isArray(ra) ? ra[0] || 0 : ra || 0,
      );
    }
    proc = "CalculateMarakezYarane_Draft";
  } else {
    proc = "CalculateMarakezYarane";
    for (const sid of supplyIds) {
      const exec = await labExecProc(proc as AllowedSqlProc, {
        trId,
        supplyLocationId: sid,
      });
      rowsAffected += Number(exec.rowsAffected || 0);
    }
  }

  try {
    await purgeDeadYaranePayRows(trId, isCalcDraftEnabled());
  } catch {
    /* soft */
  }
  const overlapMove = await moveSupply2MultiSupplyPersons(trId, {
    rebuild: true,
  });
  const payTable = await resolveYaranePayTable(trId);

  const pool = await getWritePool();
  const countReq = pool.request();
  countReq.input("id", sql.Int, trId);
  const cnt = await countReq.query(`
    SELECT COUNT(*) AS payedRows,
           COUNT(DISTINCT MakeOverSupplyLocationId) AS supplyCount
    FROM ${payTable}
    WHERE TransactionId = @id
  `);
  const payedRows = Number(cnt.recordset[0]?.payedRows || 0);
  const supplyCount = Number(cnt.recordset[0]?.supplyCount || 0);

  return {
    ok: true as const,
    action: "calculate_yarane" as const,
    proc,
    draft: isCalcDraftEnabled(),
    trId,
    supplyLocationId: primarySupply,
    supplyLocationIds: supplyIds,
    ms: Date.now() - started,
    rowsAffected,
    payedRows,
    supplyCount,
    excludedMultiSupply: overlapMove.savedPeople,
    message:
      overlapMove.savedPeople > 0
        ? `${proc} اجرا شد — ${supplyIds.length.toLocaleString("fa-IR")} محل تأمین · ${isCalcDraftEnabled() ? "پیش‌نویس" : "PayedMakeOvers"}=${payedRows.toLocaleString("fa-IR")} · ${overlapMove.savedPeople.toLocaleString("fa-IR")} نفر مشترک با مستمری ۳۷، ۴۰ یا ۴۳ از محل تأمین ۲ کنار گذاشته شد`
        : `${proc} اجرا شد — ${supplyIds.length.toLocaleString("fa-IR")} محل تأمین · ${isCalcDraftEnabled() ? "پیش‌نویس" : "PayedMakeOvers"}=${payedRows.toLocaleString("fa-IR")}`,
  };
}

/** Drop IsDead=1 yarane pay rows after calc (safe; MakeOver source untouched). */
async function purgeDeadYaranePayRows(
  trId: number,
  preferDraft: boolean,
): Promise<number> {
  if (!Number.isFinite(trId) || trId <= 0) return 0;
  const pool = await getWritePool();
  const table = preferDraft ? "dbo.PayedMakeOvers_Draft" : "dbo.PayedMakeOvers";
  const req = pool.request();
  req.timeout = 120_000;
  req.input("id", sql.Int, trId);
  try {
    const rs = await req.query(`
      DELETE pay
      FROM ${table} AS pay
      INNER JOIN dbo.Person AS p WITH (NOLOCK) ON p.ID = pay.PersonId
      WHERE pay.TransactionId = @id
        AND ISNULL(p.IsDead, 0) = 1;
      SELECT @@ROWCOUNT AS removed;
    `);
    return Number(rs.recordset?.[0]?.removed ?? 0);
  } catch (err) {
    if (preferDraft) return purgeDeadYaranePayRows(trId, false);
    throw err;
  }
}

/** Whitelisted Calculate* SP (lab only). Long-running — 30 min request timeout. */
export async function labExecProc(
  proc: AllowedSqlProc,
  params: { trId: number; supplyLocationId?: number; syncIt?: boolean },
) {
  requireLab();
  assertSqlProc(proc);
  // Drop stale lab pool that still has the old 120s requestTimeout.
  await refreshLabPool();
  const pool = await getWritePool();
  const req = pool.request();
  req.timeout = LAB_CALC_REQUEST_TIMEOUT_MS;
  assertCalcNotStopped(params.trId);
  registerCalcCancel(params.trId, () => req.cancel?.());
  const started = Date.now();

  if (
    proc === "CalculateMarakezYarane" ||
    proc === "CalculateMarakezYarane_Draft"
  ) {
    if (!params.supplyLocationId) throw new Error("SupplyLocationId لازم است");
    req.input("TransactionId", sql.BigInt, params.trId);
    req.input("SupplyLocationId", sql.BigInt, params.supplyLocationId);
  } else if (proc === "PromoteYaraneDraft" || proc === "ClearYaraneDraft") {
    req.input("TransactionId", sql.BigInt, params.trId);
  } else if (proc === "ListExporMarakez") {
    // Prefer labListExporMarakez(); keep worker path working with generated name
    req.input("TranId", sql.BigInt, params.trId);
    req.input(
      "FileName",
      sql.NVarChar(510),
      defaultLabListFile(params.trId).slice(0, 510),
    );
  } else if (proc === "Export") {
    // Armaghan مستمری bank diskette — dbo.Export @name, @transactionId
    req.input("name", sql.NVarChar(100), defaultLabBankFile(params.trId));
    req.input("transactionId", sql.BigInt, params.trId);
  } else if (proc === "PromoteMostamariDraft") {
    req.input("TrId", sql.BigInt, params.trId);
    // IT sync is expensive — off unless caller explicitly passes syncIt: true.
    req.input("SyncIt", sql.Bit, params.syncIt === true ? 1 : 0);
  } else {
    // Calculate* / *_Draft / ClearMostamariDraft use @TrId
    req.input("TrId", sql.BigInt, params.trId);
  }

  let result: Awaited<ReturnType<typeof req.execute>>;
  // Always schema-qualify — avoids "Could not find stored procedure" if default schema ≠ dbo
  // (also safer across DROP/CREATE deploys on lab).
  const qualified = proc.includes(".") ? proc : `dbo.${proc}`;
  try {
    result = await req.execute(qualified);
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err);
    if (calcWasStopped(params.trId) || /cancel|abort|ECANCEL/i.test(raw)) {
      throw new Error("محاسبه متوقف شد");
    }
    if (/timeout|ETIMEOUT|Query timeout/i.test(raw)) {
      throw new Error(
        `${qualified} still running past ${LAB_CALC_REQUEST_TIMEOUT_MS / 60000} min client timeout. ` +
          `Check lab SQL for session on TrId=${params.trId}; if the SP finished, use "Skip calc (already done)" and open Report. Original: ${raw}`,
      );
    }
    if (/Could not find stored procedure/i.test(raw)) {
      throw new Error(
        `${qualified} یافت نشد روی هدف فعلی دیتابیس — آزمایشی (lab) را انتخاب کنید و مطمئن شوید SP دیپلوی شده است. Original: ${raw}`,
      );
    }
    throw err;
  } finally {
    clearCalcCancel(params.trId);
  }
  const rowsAffected = Array.isArray(result.rowsAffected)
    ? result.rowsAffected.reduce((a: number, b: number) => a + b, 0)
    : Number(result.rowsAffected || 0);

  return {
    ok: true as const,
    action: "exec_proc" as const,
    proc,
    trId: params.trId,
    supplyLocationId: params.supplyLocationId ?? null,
    ms: Date.now() - started,
    rowsAffected,
    message: `EXEC ${proc} OK (${Math.round((Date.now() - started) / 1000)}s)`,
  };
}

/** Mark Key2 as list-ready (lab stub filename, mirrors Armaghan CSV flag). */
export async function labUpdateKey2(trId: number, key2: string | null) {
  requireLab();
  const pool = await getWritePool();
  const req = pool.request();
  req.input("id", sql.BigInt, trId);
  req.input("key2", sql.NVarChar, key2);
  const started = Date.now();
  await req.query(`
    UPDATE dbo.MakeOverTransactions
    SET Key2 = @key2
    WHERE Id = @id
  `);
  return {
    ok: true as const,
    action: key2 ? ("mark_list" as const) : ("clear_list" as const),
    trId,
    key2,
    ms: Date.now() - started,
    message: key2 ? `لیست افراد تنظیم شد: ${key2}` : "لیست افراد پاک شد",
  };
}

/** Mark Key3 bank diskette flag (lab). */
export async function labUpdateKey3(trId: number, key3: string | null) {
  requireLab();
  const pool = await getWritePool();
  const req = pool.request();
  req.input("id", sql.BigInt, trId);
  req.input("key3", sql.NVarChar, key3);
  const started = Date.now();
  await req.query(`
    UPDATE dbo.MakeOverTransactions
    SET Key3 = @key3
    WHERE Id = @id
  `);
  return {
    ok: true as const,
    action: key3 ? ("mark_bank" as const) : ("clear_bank" as const),
    trId,
    key3,
    ms: Date.now() - started,
    message: key3 ? `دیسکت بانک تنظیم شد: ${key3}` : "دیسکت بانک پاک شد",
  };
}

/** Armaghan-style people-list token: `{guid}-Marakez-CSV-Zihesab-{trId}.csv` */
export function defaultLabListFile(trId: number) {
  const guid =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now().toString(16)}-${Math.random().toString(16).slice(2, 10)}-${Math.random().toString(16).slice(2, 10)}-${Math.random().toString(16).slice(2, 14)}`;
  return `${guid.toLowerCase()}-Marakez-CSV-Zihesab-${trId}.csv`;
}

export function defaultLabBankFile(trId: number) {
  return `LAB-Bank-Disk-${trId}.dat`;
}

/** Create MakeOverTransactions row (lab) — equivalent to ارمغان «تراکنش جدید». */
/** Clamp strings to MakeOverTransactions column max lengths (nvarchar chars). */
function clipNvarchar(value: string | null | undefined, maxChars: number): string | null {
  if (value == null) return null;
  const s = String(value).trim();
  if (!s) return null;
  return s.length > maxChars ? s.slice(0, maxChars) : s;
}

export async function labCreateYaraneTransaction(opts: {
  title: string;
  date: string; // YYYY-MM-DD
  registrar?: string;
  description?: string;
  /**
   * کد محل تأمین — kept for the wizard response only.
   * Do NOT write it into Key1: Armaghan «محاسبه کلید» expects NULL/GUID,
   * not a supply id like «2». Supply is restored from PayedMakeOvers /
   * Description / UI after create.
   */
  supplyLocationId?: number;
}) {
  requireLab();
  // Schema: Title nvarchar(300), Description/Registrar nvarchar(100)
  const title = clipNvarchar(opts.title, 300);
  if (!title) throw new Error("عنوان تراکنش لازم است");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(opts.date)) {
    throw new Error("تاریخ باید به صورت YYYY-MM-DD باشد");
  }
  const description = clipNvarchar(opts.description, 100);
  const registrar = clipNvarchar(opts.registrar || "پنل دیسکت پرداخت", 100) || "پنل دیسکت پرداخت";

  const pool = await getWritePool();
  const started = Date.now();

  // Lab may have optional DefinitionId; prod/155 does not — use cached schema probe.
  const caps = await getSchemaCaps();
  const hasDefinitionId = caps.hasTxnDefinitionId;

  const supplyId =
    opts.supplyLocationId && opts.supplyLocationId > 0
      ? opts.supplyLocationId
      : null;

  // Match Armaghan create: Key1 stays NULL (GUID appears later in list/bank flow).
  const req = pool.request();
  req.input("title", sql.NVarChar(300), title);
  req.input("date", sql.NVarChar(10), opts.date);
  req.input("registrar", sql.NVarChar(100), registrar);
  req.input("description", sql.NVarChar(100), description);

  const insertCols = [
    "Title",
    "Date",
    "Registrar",
    "RegistrationDateTime",
    "Description",
    "Key1",
    "Key2",
    "Key3",
    "Acceptor",
    ...(hasDefinitionId ? ["DefinitionId"] : []),
  ];
  const insertVals = [
    "@title",
    "CAST(@date AS date)",
    "@registrar",
    "CONVERT(nvarchar(100), GETDATE(), 120)",
    "@description",
    "NULL",
    "NULL",
    "NULL",
    "NULL",
    ...(hasDefinitionId ? ["NULL"] : []),
  ];

  const result = await req.query(`
    INSERT INTO dbo.MakeOverTransactions (${insertCols.join(", ")})
    OUTPUT INSERTED.Id, INSERTED.Title, INSERTED.Date, INSERTED.Registrar, INSERTED.RegistrationDateTime, INSERTED.Key1
    VALUES (${insertVals.join(", ")})
  `);

  const row = result.recordset[0];
  if (!row) throw new Error("ثبت تراکنش ناموفق");

  return {
    ok: true as const,
    action: "create_txn" as const,
    trId: Number(row.Id),
    title: row.Title as string,
    date: row.Date as string,
    registrar: row.Registrar as string | null,
    supplyLocationId: supplyId,
    ms: Date.now() - started,
    message: `تراکنش #${row.Id} ثبت شد`,
  };
}

function clampPage(page: number) {
  return Math.max(1, Number(page) || 1);
}
function clampPageSize(pageSize: number, fallback = 20) {
  return Math.min(50, Math.max(5, Number(pageSize) || fallback));
}

/** Review calculation result for wizard check step (paged sample). */
export async function labReviewYarane(
  trId: number,
  opts?: {
    page?: number;
    pageSize?: number;
    /** When false, only aggregates — no full sample table (بررسی صحت). */
    includeSample?: boolean;
  },
) {
  requireLab();
  const pool = await getWritePool();
  const page = clampPage(opts?.page ?? 1);
  const pageSize = clampPageSize(opts?.pageSize ?? 10);
  const offset = (page - 1) * pageSize;
  const includeSample = opts?.includeSample !== false;

  await moveSupply2MultiSupplyPersons(trId);
  const payTable = await resolveYaranePayTable(trId);
  const overlapPred = await yaraneSupply2OverlapExcludeSql(payTable, "p");

  const hdr = pool.request();
  hdr.input("id", sql.BigInt, trId);
  const header = await hdr.query(`
    SELECT Id, Title, Date, Registrar, RegistrationDateTime, Key1, Key2, Key3
    FROM dbo.MakeOverTransactions WHERE Id = @id
  `);
  if (!header.recordset[0]) throw new Error("تراکنش یافت نشد");

  const agg = pool.request();
  agg.input("id", sql.Int, trId);
  const aggregates = await agg.query(`
    SELECT
      COUNT(*) AS payedRows,
      COUNT(DISTINCT MakeOverSupplyLocationId) AS supplyCount,
      COUNT(DISTINCT p.CenterId) AS centerCount,
      -- Match ListExporMarakez / دیسکت Money (UniverseSubsidy only)
      SUM(CONVERT(bigint, ISNULL(UniverseSubsidy,0))) AS subsidySum
    FROM ${payTable} AS p WITH (NOLOCK)
    WHERE p.TransactionId = @id
      ${overlapPred}
  `);

  const a = aggregates.recordset[0] || {};
  const payedRows = Number(a.payedRows || 0);
  const totalPages = Math.max(1, Math.ceil(payedRows / pageSize) || 1);

  /** Excluded dead people for this txn's supply(ies) — from MakeOver source. */
  let deadCount = 0;
  let deadSubsidySum = 0;
  try {
    const deadReq = pool.request();
    deadReq.timeout = 60_000;
    deadReq.input("id", sql.Int, trId);
    const deadRs = await deadReq.query(`
      SELECT
        COUNT_BIG(*) AS deadCount,
        SUM(CONVERT(bigint, ISNULL(mo.UniverseSubsidy, 0))) AS deadSum
      FROM dbo.MakeOver AS mo WITH (NOLOCK)
      INNER JOIN dbo.Person AS per WITH (NOLOCK) ON per.ID = mo.PersonId
      WHERE ISNULL(per.IsDead, 0) = 1
        AND mo.MakeOverSupplyLocationId IN (
          SELECT DISTINCT p.MakeOverSupplyLocationId
          FROM ${payTable} AS p WITH (NOLOCK)
          WHERE p.TransactionId = @id
            AND p.MakeOverSupplyLocationId IS NOT NULL
            ${overlapPred}
        )
    `);
    deadCount = Number(deadRs.recordset[0]?.deadCount || 0);
    deadSubsidySum = Number(deadRs.recordset[0]?.deadSum || 0);
  } catch {
    /* soft — report still usable without dead stats */
  }

  if (payedRows === 0) {
    return {
      ok: true as const,
      trId,
      header: header.recordset[0],
      payedRows: 0,
      supplyCount: 0,
      centerCount: 0,
      subsidySum: 0,
      deadCount,
      deadSubsidySum,
      supplies: [],
      sampleRows: [] as Record<string, unknown>[],
      page,
      pageSize,
      total: 0,
      totalPages: 1,
      readyToApprove: false,
      centerReport: null,
      overlapCenterCount: await countMultiSupplyCenters(trId),
      message: "هنوز ردیف محاسبه‌ای نیست — محاسبه را اجرا کنید",
    };
  }

  const supplies = pool.request();
  supplies.input("id", sql.Int, trId);
  const supplyRows = await supplies.query(`
    SELECT TOP 50
      p.MakeOverSupplyLocationId AS Id,
      ISNULL(s.MakeOverSupplyLocationTitle, N'(نامشخص)') AS Title,
      COUNT_BIG(*) AS cnt,
      SUM(CONVERT(bigint, ISNULL(p.UniverseSubsidy, 0))) AS subsidySum
    FROM ${payTable} p WITH (NOLOCK)
    LEFT JOIN dbo.MakeOverSupplyLocation s WITH (NOLOCK)
      ON s.MakeOverSupplyLocationId = p.MakeOverSupplyLocationId
    WHERE p.TransactionId = @id
      ${overlapPred}
    GROUP BY p.MakeOverSupplyLocationId, s.MakeOverSupplyLocationTitle
    ORDER BY COUNT_BIG(*) DESC
  `);

  let sampleRows: Record<string, unknown>[] = [];
  if (includeSample) {
    const sample = pool.request();
    sample.input("id", sql.Int, trId);
    sample.input("offset", sql.Int, offset);
    sample.input("pageSize", sql.Int, pageSize);
    const sampleRs = await sample.query(`
      SELECT
        p.Id, Person.FirstName, Person.LastName, Person.NID,
        Center.CenterTitle, City.CityTitle, Province.ProvinceTitle,
        p.UniverseSubsidy,
        p.MakeOverSupplyLocationId
      FROM ${payTable} AS p WITH (NOLOCK)
      INNER JOIN dbo.Person WITH (NOLOCK) ON p.PersonId = Person.ID
      INNER JOIN dbo.Center WITH (NOLOCK) ON p.CenterId = Center.CenterId
      INNER JOIN dbo.City WITH (NOLOCK) ON Center.CityID = City.CityId
      INNER JOIN dbo.Province WITH (NOLOCK) ON City.ProvinceId = Province.ProvinceId
      WHERE p.TransactionId = @id
        ${overlapPred}
      ORDER BY p.Id DESC
      OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY
    `);
    sampleRows = sampleRs.recordset as Record<string, unknown>[];
  }

  let centerReport = null as Awaited<
    ReturnType<typeof buildYaraneCenterReport>
  >;
  try {
    centerReport = await buildYaraneCenterReport(trId);
  } catch {
    centerReport = null;
  }

  return {
    ok: true as const,
    trId,
    header: header.recordset[0],
    payedRows,
    supplyCount: Number(a.supplyCount || 0),
    centerCount: Number(a.centerCount || 0),
    subsidySum: Number(a.subsidySum || 0),
    deadCount,
    deadSubsidySum,
    supplies: supplyRows.recordset,
    sampleRows,
    page,
    pageSize,
    total: payedRows,
    totalPages,
    readyToApprove: payedRows > 0,
    centerReport,
    excludedMultiSupply: await countSavedMultiSupplyPersons(trId),
    overlapCenterCount: await countMultiSupplyCenters(trId),
    message:
      (await countSavedMultiSupplyPersons(trId)) > 0
        ? `${payedRows.toLocaleString("fa-IR")} ردیف محاسبه آماده بررسی است · ${(await countSavedMultiSupplyPersons(trId)).toLocaleString("fa-IR")} نفر مشترک با مستمری ۳۷، ۴۰ یا ۴۳ از پرداخت محل تأمین ۲ کنار گذاشته شد`
        : `${payedRows.toLocaleString("fa-IR")} ردیف محاسبه آماده بررسی است`,
  };
}

/** Person list with server-side pagination (ops-doc «تهیه لیست افراد»). */
export async function labYaranePersonList(
  trId: number,
  opts?: {
    page?: number;
    pageSize?: number;
    /** all | with-ibn | without-ibn — filter on Center.IBN */
    ibnScope?: "all" | "with-ibn" | "without-ibn";
    excludeMoheb?: boolean;
  },
) {
  const ibnScope = parseYaraneExportIbnScope(opts?.ibnScope || "all");
  const ibnPred = yaraneIbnScopeSql(ibnScope);
  const pool = await getReadPool();
  const page = clampPage(opts?.page ?? 1);
  const pageSize = clampPageSize(opts?.pageSize ?? 10);
  const offset = (page - 1) * pageSize;
  const started = Date.now();

  await moveSupply2MultiSupplyPersons(trId);
  const payTable =
    opts?.excludeMoheb && (await yaraneDraftHasRows(trId))
      ? "dbo.PayedMakeOvers_Draft"
      : await resolveYaranePayTable(trId);
  const { mohebReturnDraftFilter } = await import("@/lib/lab/moheb-return");
  const mohebPred = opts?.excludeMoheb
    ? await mohebReturnDraftFilter("yarane", payTable, "p")
    : "";
  const overlapPred = await yaraneSupply2OverlapExcludeSql(payTable, "p");
  const countReq = pool.request();
  countReq.timeout = 60_000;
  countReq.input("id", sql.Int, trId);
  // «همه»: count only pay table (no Center join). Filtered scopes keep Center.
  const countRs = await countReq.query(
    ibnScope === "all"
      ? `
    SELECT COUNT(*) AS total
    FROM ${payTable} AS p WITH (NOLOCK)
    WHERE p.TransactionId = @id
      ${mohebPred}
      ${overlapPred}
  `
      : `
    SELECT COUNT(*) AS total
    FROM ${payTable} AS p WITH (NOLOCK)
    INNER JOIN dbo.Center WITH (NOLOCK)
      ON p.CenterId = Center.CenterId
    WHERE p.TransactionId = @id
      ${ibnPred}
      ${mohebPred}
      ${overlapPred}
  `,
  );
  const total = Number(countRs.recordset[0]?.total || 0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize) || 1);

  const req = pool.request();
  req.timeout = 60_000;
  req.input("id", sql.Int, trId);
  req.input("offset", sql.Int, offset);
  req.input("pageSize", sql.Int, pageSize);
  // Armaghan diskette cols + wizard preview extras (Tel / active).
  const result = await req.query(`
    SELECT
      ${YARANE_ARMAGHAN_LIST_SELECT},
      LTRIM(RTRIM(ISNULL(cntr.Tel, N''))) AS Tel,
      CASE WHEN ISNULL(cntr.IsEnabled, 0) = 1 THEN N'فعال' ELSE N'غیرفعال' END AS CenterActive
    FROM ${payTable} AS p WITH (NOLOCK)
    INNER JOIN dbo.Person AS per WITH (NOLOCK) ON per.ID = p.PersonId
    INNER JOIN dbo.Center AS cntr WITH (NOLOCK) ON cntr.CenterId = p.CenterId
    INNER JOIN dbo.City AS cit WITH (NOLOCK) ON cit.CityId = cntr.CityID
    INNER JOIN dbo.Province AS pr WITH (NOLOCK) ON pr.ProvinceId = cit.ProvinceId
    INNER JOIN dbo.CenterSubCatagory AS ssc WITH (NOLOCK)
      ON ssc.CenterSubCatagoryId = cntr.CenterSubCatagoryId
    WHERE p.TransactionId = @id
      ${ibnPred.replace(/Center\./g, "cntr.")}
      ${mohebPred}
      ${overlapPred}
    ORDER BY p.Id DESC
    OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY
  `);
  return {
    ok: true as const,
    trId,
    ibnScope,
    ms: Date.now() - started,
    page,
    pageSize,
    total,
    totalPages,
    columns: [...YARANE_ARMAGHAN_LIST_COLS, "Tel", "CenterActive"],
    rows: result.recordset as Record<string, unknown>[],
    message:
      ibnScope === "without-ibn"
        ? `${total.toLocaleString("fa-IR")} ردیف فاقد شبا · صفحه ${page}`
        : ibnScope === "with-ibn"
          ? `${total.toLocaleString("fa-IR")} ردیف با شبا · صفحه ${page}`
          : `${total.toLocaleString("fa-IR")} ردیف · صفحه ${page}`,
  };
}

/**
 * Read-only subsidy min/max rows for a supply location (paged).
 * Used by settings «مبالغ یارانه» — same table CalculateMarakezYarane reads.
 */
export async function labYaraneThresholds(
  supplyLocationId: number,
  opts?: { page?: number; pageSize?: number },
) {
  if (!Number.isFinite(supplyLocationId) || supplyLocationId <= 0) {
    throw new Error("SupplyLocationId نامعتبر");
  }
  const pool = await getReadPool();
  const page = clampPage(opts?.page ?? 1);
  const pageSize = clampPageSize(opts?.pageSize ?? 10);
  const offset = (page - 1) * pageSize;
  const started = Date.now();

  const countReq = pool.request();
  countReq.input("sid", sql.BigInt, supplyLocationId);
  const countRs = await countReq.query(`
    SELECT COUNT(*) AS total
    FROM dbo.MakeOverSupplyLocationCenterCatagory WITH (NOLOCK)
    WHERE MakeOverSupplyLocationId = @sid
  `);
  const total = Number(countRs.recordset[0]?.total || 0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const req = pool.request();
  req.input("sid", sql.BigInt, supplyLocationId);
  req.input("offset", sql.Int, offset);
  req.input("pageSize", sql.Int, pageSize);
  const result = await req.query(`
    SELECT
      MakeOverSupplyLocationCenterCatagoryId,
      MakeOverSupplyLocationId,
      CenterSubCatagoryId,
      PermitNoName,
      NoNameMaxSubsidy,
      NoNameMinSubsidy,
      NormalMaxSubsidy,
      NormalMinSubsidy,
      MakeOverActivityId,
      Budget,
      SpecialCaseMinSubsidy,
      SpecialCaseMaxSubSidy,
      Rate
    FROM dbo.MakeOverSupplyLocationCenterCatagory WITH (NOLOCK)
    WHERE MakeOverSupplyLocationId = @sid
    ORDER BY MakeOverSupplyLocationCenterCatagoryId
    OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY
  `);
  return {
    ok: true as const,
    supplyLocationId,
    ms: Date.now() - started,
    page,
    pageSize,
    total,
    totalPages,
    columns: result.recordset[0] ? Object.keys(result.recordset[0]) : [],
    rows: result.recordset as Record<string, unknown>[],
    message:
      total > 0
        ? `${total.toLocaleString("fa-IR")} ردیف مبلغ برای محل تأمین #${supplyLocationId}`
        : "مبلغی برای این محل تأمین یافت نشد",
  };
}

/**
 * Same path Armaghan uses via ListExporMarakez BCP:
 * \\sqlcluster\MSSQLSERVER\Docs\Documents\Diskette\{FileName}
 */
export const YARANE_DISKETTE_UNC =
  process.env.PAYDISK_YARANE_DISKETTE_UNC?.trim() ||
  String.raw`\\sqlcluster\MSSQLSERVER\Docs\Documents\Diskette`;

/**
 * EXEC ListExporMarakez @TranId, @FileName
 * — sets Key2 and BCP-exports CSV to the shared Diskette folder.
 */
export async function labListExporMarakez(trId: number, fileName?: string) {
  requireLab();
  if (!Number.isFinite(trId) || trId <= 0) {
    throw new Error("TransactionId نامعتبر");
  }
  const key2 = (fileName && fileName.trim()) || defaultLabListFile(trId);
  assertSqlProc("ListExporMarakez");
  await refreshLabPool();
  const pool = await getWritePool();
  const req = pool.request();
  req.timeout = LAB_CALC_REQUEST_TIMEOUT_MS;
  req.input("TranId", sql.BigInt, trId);
  // Key2 is nvarchar(510) on MakeOverTransactions — 100 truncates GUID filenames.
  req.input("FileName", sql.NVarChar(510), key2.slice(0, 510));
  const started = Date.now();
  try {
    await req.execute("ListExporMarakez");
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err);
    if (/timeout|ETIMEOUT|Query timeout/i.test(raw)) {
      throw new Error(
        `ListExporMarakez بیش از ${LAB_CALC_REQUEST_TIMEOUT_MS / 60000} دقیقه طول کشید — ` +
          `ممکن است BCP هنوز روی SQL در حال اجرا باشد. Original: ${raw}`,
      );
    }
    throw err;
  }

  const keyRs = await pool
    .request()
    .input("id", sql.BigInt, trId)
    .query(`
      SELECT Key2
      FROM dbo.MakeOverTransactions WITH (NOLOCK)
      WHERE Id = @id
    `);
  const dbKey2 =
    keyRs.recordset[0]?.Key2 != null
      ? String(keyRs.recordset[0].Key2).trim()
      : "";
  const finalKey2 = dbKey2 || key2;
  const uncPath = `${YARANE_DISKETTE_UNC}\\${finalKey2}`;

  return {
    ok: true as const,
    action: "list_export_marakez" as const,
    proc: "ListExporMarakez" as const,
    trId,
    key2: finalKey2,
    uncPath,
    ms: Date.now() - started,
    message: `ListExporMarakez — Key2=${finalKey2} · ${uncPath}`,
  };
}

/**
 * Approve: write Armaghan CSV to Diskette UNC from Node (no xp_cmdshell),
 * then set Key2. Falls back to EXEC ListExporMarakez if UNC write fails.
 */
export async function labApproveYarane(trId: number) {
  requireLab();
  let review = await labReviewYarane(trId, { pageSize: 5 });
  if (!review.readyToApprove) {
    throw new Error("بدون ردیف محاسبه نمی‌توان تایید کرد");
  }

  // Promote draft → live PayedMakeOvers before Key2 / diskette (Armaghan path needs live).
  // Merge missing draft rows when live already contains partial row-level approvals.
  let mohebLivePending = 0;
  await moveSupply2MultiSupplyPersons(trId);
  if (isCalcDraftEnabled() && (await yaraneDraftHasRows(trId))) {
    const { promoteDraftExcludingMoheb, countLiveMohebMatches } =
      await import("@/lib/lab/moheb-return");
    const liveAlready = await yaraneLiveHasRows(trId);
    if (liveAlready) {
      const { excludeSavedMohebFromLive } = await import("@/lib/lab/moheb-return");
      await excludeSavedMohebFromLive("yarane", trId);
    }
    // Custom promote skips Moheb returns and supply-2 people saved as
    // multi-supply, and leaves already-approved live rows untouched.
    await promoteDraftExcludingMoheb("yarane", trId);
    if (liveAlready) {
      mohebLivePending = await countLiveMohebMatches("yarane", trId);
      review = await labReviewYarane(trId, { pageSize: 5 });
      if (!review.readyToApprove) {
        throw new Error("پس از ادغام ردیف‌ها، مورد قابل تاییدی برای این تراکنش نمانده است");
      }
    }
  }

  const key2 = defaultLabListFile(trId);
  const started = Date.now();

  // Ops may disable Armaghan/UNC writes (PAYDISK_ARMAGHAN_WRITE=false).
  if (!isArmaghanWriteEnabled()) {
    await labUpdateKey2(trId, key2);
    return {
      ok: true as const,
      action: "approve" as const,
      trId,
      key2,
      uncPath: null,
      downloadUrl: null,
      method: "skipped-armaghan" as const,
      bytes: 0,
      payedRows: review.payedRows,
      listMs: Date.now() - started,
      ms: Date.now() - started,
      mohebLivePending,
      message: `تایید شد — Key2=${key2} (نوشتن دیسکت ارمغان غیرفعال است)`,
    };
  }

  let uncPath = `${YARANE_DISKETTE_UNC}\\${key2}`;
  let method: "unc-node" | "list-expor-marakez" = "unc-node";
  let bytes = 0;
  const errors: string[] = [];

  try {
    const { writeYaraneArmaghanDisketteFile } = await import(
      "@/lib/lab/yarane-export"
    );
    const written = await writeYaraneArmaghanDisketteFile(trId, key2);
    uncPath = written.uncPath;
    bytes = written.bytes;
    await labUpdateKey2(trId, key2);
  } catch (uncErr) {
    errors.push(uncErr instanceof Error ? uncErr.message : String(uncErr));
    try {
      if (mohebLivePending > 0) {
        throw new Error(
          `ListExporMarakez استفاده نشد چون ${mohebLivePending.toLocaleString("fa-IR")} ردیف برگشتی محب هنوز در جدول اصلی است`,
        );
      }
      const exported = await labListExporMarakez(trId, key2);
      method = "list-expor-marakez";
      uncPath = exported.uncPath;
    } catch (spErr) {
      errors.push(spErr instanceof Error ? spErr.message : String(spErr));
      throw new Error(
        `تایید ناموفق — نتوانستیم فایل را در مسیر ارمغان بنویسیم.\n` +
          `۱) نوشتن مستقیم Node روی UNC: ${errors[0]}\n` +
          `۲) ListExporMarakez/xp_cmdshell: ${errors[1] || "—"}\n` +
          `مسیر هدف: ${YARANE_DISKETTE_UNC}\\{FileName}\n` +
          `یا به حساب اجرای پنل دسترسی Write روی آن share بدهید، یا به behqlik دسترسی EXECUTE روی xp_cmdshell.`,
      );
    }
  }

  let downloadUrl: string | null = null;
  try {
    const { armaghanDisketteDownloadUrl } = await import(
      "@/lib/armaghan/get-list-makeover"
    );
    downloadUrl = armaghanDisketteDownloadUrl(key2);
  } catch {
    downloadUrl = null;
  }

  return {
    ok: true as const,
    action: "approve" as const,
    trId,
    key2,
    uncPath,
    downloadUrl,
    method,
    bytes,
    payedRows: review.payedRows,
    listMs: Date.now() - started,
    ms: Date.now() - started,
    mohebLivePending,
    message:
      mohebLivePending
        ? `تایید شد — ${mohebLivePending.toLocaleString("fa-IR")} ردیف برگشتی محب به‌خاطر تطبیق غیریکتا در جدول اصلی ماند`
        : method === "unc-node"
        ? `تایید شد — فایل روی مسیر ارمغان نوشته شد (${key2})`
        : `تایید شد — ListExporMarakez فایل را ساخت (${key2})`,
  };
}

/**
 * Safe cancel / revert for a یارانه txn:
 * 1) DELETE draft and live pay rows, then stop if either table still has rows
 * 2) DELETE Moheb returns, multi-supply persons, and panel review tables
 * 3) clear Key2/Key3 and DELETE header MakeOverTransactions (default)
 */
export async function labCancelYaraneTransaction(
  trId: number,
  opts?: { deleteHeader?: boolean },
) {
  requireLab();
  if (!Number.isFinite(trId) || trId <= 0) {
    throw new Error("شناسه تراکنش نامعتبر");
  }
  const deleteHeader = opts?.deleteHeader !== false;
  const pool = await getWritePool();
  const started = Date.now();

  const hdr = await pool
    .request()
    .input("id", sql.BigInt, trId)
    .query(`
      SELECT Id, Title, Key2, Key3
      FROM dbo.MakeOverTransactions WITH (NOLOCK)
      WHERE Id = @id
    `);
  if (!hdr.recordset[0]) {
    throw new Error(`تراکنش #${trId} یافت نشد`);
  }

  if (isCalcDraftEnabled()) {
    try {
      await labExecProc("ClearYaraneDraft", { trId });
    } catch {
      /* empty draft ok */
    }
  }
  const draftDel = await pool
    .request()
    .input("id", sql.Int, trId)
    .query(`
      DECLARE @cnt int = 0;
      IF OBJECT_ID(N'dbo.PayedMakeOvers_Draft', N'U') IS NOT NULL
      BEGIN
        DELETE FROM dbo.PayedMakeOvers_Draft WHERE TransactionId = @id;
        SET @cnt = @@ROWCOUNT;
      END
      SELECT @cnt AS cnt;
    `);
  const draftDeleted = Number(draftDel.recordset?.[0]?.cnt || 0);
  const beforePayed = Number(
    (
      await pool
        .request()
        .input("id", sql.Int, trId)
        .query(`
          SELECT COUNT_BIG(*) AS c
          FROM dbo.PayedMakeOvers WITH (NOLOCK)
          WHERE TransactionId = @id
        `)
    ).recordset[0]?.c || 0,
  );

  await pool
    .request()
    .input("id", sql.BigInt, trId)
    .query(`
      UPDATE dbo.MakeOverTransactions
      SET Key2 = NULL, Key3 = NULL
      WHERE Id = @id
    `);

  const delPayed = await pool
    .request()
    .input("id", sql.Int, trId)
    .query(`
      DELETE FROM dbo.PayedMakeOvers
      WHERE TransactionId = @id
    `);
  const payedDeleted = Array.isArray(delPayed.rowsAffected)
    ? delPayed.rowsAffected.reduce((a, b) => a + b, 0)
    : Number(delPayed.rowsAffected || 0);

  const left = Number(
    (
      await pool
        .request()
        .input("id", sql.Int, trId)
        .query(`
          SELECT COUNT_BIG(*) AS c
          FROM dbo.PayedMakeOvers WITH (NOLOCK)
          WHERE TransactionId = @id
        `)
    ).recordset[0]?.c || 0,
  );
  if (left > 0) {
    throw new Error(
      `لغو ناقص: هنوز ${left} ردیف جدول اصلی مانده — برگشتی‌ها و هدر حذف نشد`,
    );
  }
  const draftLeft = Number(
    (
      await pool
        .request()
        .input("id", sql.Int, trId)
        .query(`
          DECLARE @c bigint = 0;
          IF OBJECT_ID(N'dbo.PayedMakeOvers_Draft', N'U') IS NOT NULL
            SELECT @c = COUNT_BIG(*)
            FROM dbo.PayedMakeOvers_Draft WITH (NOLOCK)
            WHERE TransactionId = @id;
          SELECT @c AS c;
        `)
    ).recordset[0]?.c || 0,
  );
  if (draftLeft > 0) {
    throw new Error(
      `لغو ناقص: هنوز ${draftLeft} ردیف پیش‌نویس مانده — برگشتی‌ها و هدر حذف نشد`,
    );
  }

  const { deleteMohebReturns } = await import("@/lib/lab/moheb-return");
  await deleteMohebReturns("yarane", trId);
  await deleteSavedMultiSupplyPersons(trId);
  const { deleteTxnPanelArtifacts } = await import("@/lib/lab/txn-panel-cleanup");
  await deleteTxnPanelArtifacts("yarane", trId);

  let headerDeleted = false;
  if (deleteHeader) {
    const delHdr = await pool
      .request()
      .input("id", sql.BigInt, trId)
      .query(`
        DELETE FROM dbo.MakeOverTransactions
        WHERE Id = @id
      `);
    headerDeleted =
      (Array.isArray(delHdr.rowsAffected)
        ? delHdr.rowsAffected.reduce((a, b) => a + b, 0)
        : Number(delHdr.rowsAffected || 0)) > 0;
  }

  return {
    ok: true as const,
    action: "cancel" as const,
    trId,
    title: hdr.recordset[0].Title != null ? String(hdr.recordset[0].Title) : null,
    beforePayedRows: beforePayed,
    payedDeleted,
    clearedKeys: true as const,
    headerDeleted,
    ms: Date.now() - started,
    message: headerDeleted
      ? `تراکنش #${trId} لغو شد — ${draftDeleted.toLocaleString("fa-IR")} ردیف پیش‌نویس، ${payedDeleted.toLocaleString("fa-IR")} ردیف جدول اصلی و برگشتی‌های محب حذف و هدر پاک شد`
      : `پیش‌نویس #${trId}: ${draftDeleted.toLocaleString("fa-IR")} ردیف پیش‌نویس و ${payedDeleted.toLocaleString("fa-IR")} ردیف جدول اصلی پاک شد (هدر مانده)`,
  };
}
