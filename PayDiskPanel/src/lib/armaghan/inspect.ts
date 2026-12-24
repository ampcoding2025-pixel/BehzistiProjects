import {
  getReadPool,
  getSchemaCaps,
  getSqlTypes,
  isLabDb,
  sql,
} from "@/lib/db/pool";
import type { DbSchemaCaps } from "@/lib/db/schema";
import { loadUsers } from "@/lib/auth/users";
import { formatFaDate, formatTxnTitleFa } from "@/lib/format";

export type ArmaghanTxnListItem = {
  Id: number;
  Title: string | null;
  Date: string | null;
  /** UserID stored on the transaction */
  Registrar: string | null;
  /** First+Last from Personnel when mapped */
  RegistrarName: string | null;
  /** Display: «نام (UserID)» when name exists */
  RegistrarLabel: string | null;
  RegistrationDateTime: string | null;
  Key1: string | null;
  Key2: string | null;
  Key3: string | null;
  /** Exact count when loaded; list queries leave this 0 and set payedRowsExact=false. */
  payedRows: number;
  /** false = list skipped heavy COUNT (show dash + load). */
  payedRowsExact?: boolean;
  supplyCount: number;
  /** Live main-table rows exist. Those transactions are not drafts. */
  writtenToMain?: boolean;
  stage: ArmaghanStageId;
  stageLabel: string;
  deviations: string[];
  currentStep?: string;
  currentStepLabel?: string;
};

function allowlistDisplayName(username: string | null | undefined) {
  const uid = (username || "").trim();
  if (!uid) return null;
  const hit = loadUsers().find(
    (u) => u.username.toLowerCase() === uid.toLowerCase(),
  );
  return hit?.displayName?.trim() || null;
}

/** Prefer personnel name, then panel allowlist displayName. */
export function resolveRegistrarLabel(
  userId: string | null | undefined,
  personName?: string | null,
) {
  const id = (userId || "").trim() || null;
  const name =
    (personName || "").trim() || allowlistDisplayName(id) || null;
  if (name && id && name.toLowerCase() !== id.toLowerCase()) {
    return `${name} (${id})`;
  }
  return name || id;
}

/** JOIN path: Registrar UserID → User → one Personnel (TOP 1) — avoids MappedPersonnel fan-out. */
const REGISTRAR_JOINS = `
  LEFT JOIN dbo.[User] ru WITH (NOLOCK)
    ON ru.UserID COLLATE DATABASE_DEFAULT = t.Registrar COLLATE DATABASE_DEFAULT
  OUTER APPLY (
    SELECT TOP 1
      per.FirstName,
      per.LastName,
      NULLIF(LTRIM(RTRIM(ISNULL(per.FirstName, N'') + N' ' + ISNULL(per.LastName, N''))), N'') AS RegistrarName
    FROM dbo.MappedPersonnel mp WITH (NOLOCK)
    INNER JOIN dbo.Personnel per WITH (NOLOCK) ON per.Id = mp.PersonnelId
    WHERE mp.UserId = ru.ID
  ) rper
`;

const REGISTRAR_NAME_EXPR = `rper.RegistrarName`;

export type ArmaghanStageId =
  | "txn"
  | "type"
  | "calc"
  | "list"
  | "manager";

export const ARMAGHAN_STAGES: {
  id: ArmaghanStageId;
  label: string;
  armaghan: string;
}[] = [
  { id: "txn", label: "تراکنش", armaghan: "دکمه جدید / ثبت" },
  { id: "type", label: "نوع محاسبه", armaghan: "مودال نوع + محل تأمین" },
  { id: "calc", label: "محاسبه", armaghan: "کلید محاسبه / PayedMakeOvers" },
  { id: "list", label: "لیست افراد", armaghan: "تهیه لیست افراد" },
  { id: "manager", label: "گزارش و اقدام", armaghan: "بازرسی مدیر" },
];

function filled(v: unknown) {
  return v != null && String(v).trim() !== "" && String(v).trim() !== "0";
}

export function inferStage(row: {
  payedRows: number;
  Key2: string | null;
  Key3: string | null;
}): { stage: ArmaghanStageId; stageLabel: string; deviations: string[] } {
  const hasCalc = Number(row.payedRows) > 0;
  const hasList = filled(row.Key2);
  const hasBank = filled(row.Key3);
  const deviations: string[] = [];

  if (hasCalc && !hasList) {
    deviations.push("محاسبه شده ولی لیست افراد خالی است — انحراف بحرانی قبل از مالی");
  }
  if (hasList && !hasCalc) {
    deviations.push("لیست افراد پر است ولی ردیف محاسبه صفر است — ناسازگاری");
  }
  if (!hasCalc && !hasList) {
    deviations.push("فقط ثبت شده؛ محاسبه و لیست انجام نشده");
  }
  if (hasList && !hasBank) {
    deviations.push("لیست آماده است؛ دیسکت بانک معمولاً با مالی است — اختیاری");
  }

  let stage: ArmaghanStageId = "txn";
  if (hasBank) stage = "manager";
  else if (hasList) stage = "manager";
  else if (hasCalc) stage = "list";
  else stage = "type";

  const label =
    ARMAGHAN_STAGES.find((s) => s.id === stage)?.label || stage;
  return { stage, stageLabel: label, deviations };
}

export type TriFilter = "" | "yes" | "no";

export type TxnListFilters = {
  q?: string;
  page?: number;
  pageSize?: number;
  /** Approved: Key2 filled, or already written to PayedMakeOvers */
  approvedOnly?: boolean;
  /** Draft: Key2 empty and no rows in PayedMakeOvers */
  draftOnly?: boolean;
  /**
   * Restrict by MakeOverSupplyLocationId.
   * Matches Key1 (wizard) or any PayedMakeOvers supply on the txn.
   * null/undefined = no restriction; [] = empty result.
   */
  allowedSupplyIds?: number[] | null;
  /** Filter to one supply / type (legacy single) */
  supplyLocationId?: number | null;
  /** Filter to one or more supply / types (preferred) */
  supplyLocationIds?: number[] | null;
  /** Inclusive ISO date YYYY-MM-DD */
  dateFrom?: string | null;
  dateTo?: string | null;
  /** دیسکت بانک (Key3) */
  hasBank?: TriFilter;
  /** لیست افراد (Key2) */
  hasPeopleList?: TriFilter;
  /** ثبت‌کننده — UserID or name fragment */
  registrar?: string | null;
  /**
   * Operators with type ACL: keep their own Key2-empty drafts visible even when
   * Description/Key1 supply matching is imperfect (wizard uses `#104 · …`).
   */
  draftOwnerUserId?: string | null;
  /** When set, keep only these transaction ids. Empty array means no rows. */
  transactionIds?: number[] | null;
};

function bindListParams(
  req: {
    input: (name: string, type: unknown, value: unknown) => unknown;
  },
  types: { NVarChar: unknown; Int: unknown; Date: unknown },
  opts: {
    q: string;
    dateFrom: string | null;
    dateTo: string | null;
    typeId: number | null;
    typeIdText: string | null;
    registrar: string | null;
    draftOwnerUserId?: string | null;
    exactId?: number | null;
    offset?: number;
    pageSize?: number;
  },
) {
  if (opts.q) req.input("q", types.NVarChar, `%${opts.q}%`);
  if (opts.exactId != null) req.input("exactId", types.Int, opts.exactId);
  if (opts.dateFrom) req.input("dateFrom", types.Date, opts.dateFrom);
  if (opts.dateTo) req.input("dateTo", types.Date, opts.dateTo);
  if (opts.typeId != null) req.input("typeId", types.Int, opts.typeId);
  if (opts.typeIdText) req.input("typeIdText", types.NVarChar, opts.typeIdText);
  if (opts.registrar) {
    req.input("registrar", types.NVarChar, `%${opts.registrar}%`);
  }
  if (opts.draftOwnerUserId) {
    req.input("draftOwner", types.NVarChar, opts.draftOwnerUserId);
  }
  if (opts.offset != null) req.input("offset", types.Int, opts.offset);
  if (opts.pageSize != null) req.input("pageSize", types.Int, opts.pageSize);
}

export async function listArmaghanTransactions(opts: TxnListFilters) {
  const pageSize = Math.min(50, Math.max(1, opts.pageSize || 10));
  const page = Math.max(1, opts.page || 1);
  const q = (opts.q || "").trim();
  const exactId = /^\d{1,9}$/.test(q) ? Number(q) : null;
  // A typed transaction number should find that row even when the list is
  // filtered to approved — drafts such as a calculated یارانه stay hidden otherwise.
  const approvedOnly = !!opts.approvedOnly && !opts.draftOnly && exactId == null;
  const draftOnly = !!opts.draftOnly && exactId == null;
  const allowed = opts.allowedSupplyIds;
  const dateFrom = (opts.dateFrom || "").trim() || null;
  const dateTo = (opts.dateTo || "").trim() || null;
  const registrar = (opts.registrar || "").trim() || null;
  const draftOwnerUserId = (opts.draftOwnerUserId || "").trim() || null;

  const rawFilterIds = [
    ...(Array.isArray(opts.supplyLocationIds) ? opts.supplyLocationIds : []),
    ...(opts.supplyLocationId != null ? [opts.supplyLocationId] : []),
  ]
    .map(Number)
    .filter((n) => Number.isFinite(n) && n > 0)
    .map((n) => Math.trunc(n));
  const filterTypeIds = [...new Set(rawFilterIds)];

  if (Array.isArray(allowed) && allowed.length === 0) {
    return { items: [] as ArmaghanTxnListItem[], total: 0, page, pageSize, totalPages: 1 };
  }

  const caps = await getSchemaCaps();
  const useDefs = definitionTypeMatchSql(caps);

  const yaraneMainExists = `EXISTS (
        SELECT 1 FROM dbo.PayedMakeOvers px WITH (NOLOCK)
        WHERE px.TransactionId = t.Id
      )`;
  const approvedClause = approvedOnly
    ? ` AND (
        (t.Key2 IS NOT NULL AND t.Key2 <> N'')
        OR ${yaraneMainExists}
      )`
    : draftOnly
      ? ` AND (t.Key2 IS NULL OR t.Key2 = N'')
        AND NOT ${yaraneMainExists}`
      : "";

  const allowedIds = Array.isArray(allowed)
    ? [...new Set(allowed.map(Number).filter((n) => Number.isFinite(n) && n > 0))]
    : null;

  // User type filter ∩ ACL (when both present)
  let effectiveTypeIds: number[] | null = null;
  if (filterTypeIds.length && allowedIds) {
    const allow = new Set(allowedIds);
    effectiveTypeIds = filterTypeIds.filter((id) => allow.has(id));
    if (!effectiveTypeIds.length) {
      return { items: [] as ArmaghanTxnListItem[], total: 0, page, pageSize, totalPages: 1 };
    }
  } else if (filterTypeIds.length) {
    effectiveTypeIds = filterTypeIds;
  } else if (allowedIds && allowedIds.length) {
    effectiveTypeIds = allowedIds;
  }

  const typeListSql =
    effectiveTypeIds && effectiveTypeIds.length
      ? effectiveTypeIds.map((n) => String(n)).join(",")
      : null;

  // Type/ACL (header-driven — like mostamari Ky filter):
  // Prefer EXISTS keyed by TransactionId while scanning Id DESC for the page.
  // Avoid IN (SELECT DISTINCT TransactionId FROM PayedMakeOvers …): that
  // materializes huge supply cohorts (e.g. فرزندان) and makes filters crawl.
  // Lab (defs): Key1 numeric or MakeOverDefinitions.SupplyLocationId.
  // Draft/all on 155/157: also Description / Key1 for pre-calc rows.
  // Correlated EXISTS with a wide supply IN-list scanned PayedMakeOvers per
  // transaction (~12s for a 56-type operator). OUTER APPLY TOP 1 stops at the
  // first matching pay row and keeps the same ACL result.
  const supplyApplySql =
    typeListSql && !useDefs && !draftOnly
      ? `OUTER APPLY (
        SELECT TOP 1 1 AS hit
        FROM dbo.PayedMakeOvers px WITH (NOLOCK)
        WHERE px.TransactionId = t.Id
          AND px.MakeOverSupplyLocationId IN (${typeListSql})
      ) supplyHit`
      : "";
  const payedSupplyExists = supplyApplySql ? "supplyHit.hit = 1" : "0=1";
  // Wizard Description/Title: "#104 · shortFa", or multi-supply "#104,#106,#108".
  const supplyHashExists =
    effectiveTypeIds && effectiveTypeIds.length
      ? `EXISTS (
        SELECT 1
        FROM (VALUES ${effectiveTypeIds.map((id) => `(${id})`).join(",")}) AS a(sid)
        WHERE t.Description LIKE N'%#' + CAST(a.sid AS nvarchar(12)) + N' ·%'
           OR t.Title LIKE N'%#' + CAST(a.sid AS nvarchar(12)) + N' ·%'
           OR (N',' + REPLACE(ISNULL(t.Description, N''), N' ', N'') + N',')
                LIKE N'%,' + N'#' + CAST(a.sid AS nvarchar(12)) + N',%'
           OR (N',' + REPLACE(ISNULL(t.Title, N''), N' ', N'') + N',')
                LIKE N'%,' + N'#' + CAST(a.sid AS nvarchar(12)) + N',%'
      )`
      : "0=1";
  const draftOwnerOr = draftOwnerUserId
    ? ` OR (
        (t.Key2 IS NULL OR t.Key2 = N'')
        AND LOWER(LTRIM(RTRIM(ISNULL(t.Registrar, N'')))) = LOWER(@draftOwner)
      )`
    : "";
  // Draft list: header-only match (Key1 / "#id ·" hash / draft owner).
  // Never EXISTS into PayedMakeOvers — drafts rarely have live pay rows and that
  // probe makes status=draft + type/ACL filters crawl.
  const typeClause = typeListSql
    ? useDefs
      ? ` AND (
      TRY_CONVERT(int, NULLIF(LTRIM(RTRIM(t.Key1)), N'')) IN (${typeListSql})
      OR EXISTS (
        SELECT 1 FROM dbo.MakeOverDefinitions d1 WITH (NOLOCK)
        WHERE d1.Id = t.DefinitionId
          AND d1.SupplyLocationId IN (${typeListSql})
      )
      OR ${supplyHashExists}
      ${draftOwnerOr}
    )`
      : draftOnly
        ? ` AND (
      TRY_CONVERT(int, NULLIF(LTRIM(RTRIM(t.Key1)), N'')) IN (${typeListSql})
      OR ${supplyHashExists}
      ${draftOwnerOr}
    )`
        : approvedOnly
          ? ` AND ${payedSupplyExists}`
          : ` AND (
      ${payedSupplyExists}
      OR EXISTS (
        SELECT 1
        FROM dbo.MakeOverSupplyLocation s WITH (NOLOCK)
        WHERE s.MakeOverSupplyLocationId IN (${typeListSql})
          AND t.Description IS NOT NULL
          AND LTRIM(RTRIM(t.Description)) = LTRIM(RTRIM(s.MakeOverSupplyLocationTitle))
      )
      OR TRY_CONVERT(int, NULLIF(LTRIM(RTRIM(t.Key1)), N'')) IN (${typeListSql})
      OR ${supplyHashExists}
      ${draftOwnerOr}
    )`
    : "";

  const dateClause = [
    dateFrom ? ` AND t.Date >= @dateFrom` : "",
    dateTo ? ` AND t.Date <= @dateTo` : "",
  ].join("");

  const keyFilled = (col: string) =>
    `(${col} IS NOT NULL AND ${col} <> N'' AND ${col} <> N'0')`;
  const keyEmpty = (col: string) =>
    `(${col} IS NULL OR ${col} = N'' OR ${col} = N'0')`;

  const bankClause =
    opts.hasBank === "yes"
      ? ` AND ${keyFilled("t.Key3")}`
      : opts.hasBank === "no"
        ? ` AND ${keyEmpty("t.Key3")}`
        : "";

  const peopleClause =
    opts.hasPeopleList === "yes"
      ? ` AND ${keyFilled("t.Key2")}`
      : opts.hasPeopleList === "no"
        ? ` AND ${keyEmpty("t.Key2")}`
        : "";

  const needsRegistrarJoin = !!(registrar || (q && exactId == null));

  const idList = Array.isArray(opts.transactionIds)
    ? [...new Set(opts.transactionIds.map((id) => Math.trunc(Number(id))).filter((id) => id > 0))]
    : null;
  if (idList && idList.length === 0) {
    return { items: [] as ArmaghanTxnListItem[], total: 0, page, pageSize, totalPages: 1 };
  }
  const idClause = idList ? ` AND t.Id IN (${idList.join(",")})` : "";

  const registrarClause = registrar
    ? `
    AND (
      t.Registrar LIKE @registrar OR
      rper.FirstName LIKE @registrar OR
      rper.LastName LIKE @registrar OR
      (${REGISTRAR_NAME_EXPR}) LIKE @registrar
    )`
    : "";

  const searchClause = q
    ? exactId != null
      ? `(t.Id = @exactId OR t.Title LIKE @q)`
      : needsRegistrarJoin
        ? `(t.Title LIKE @q OR CAST(t.Id AS nvarchar(30)) LIKE @q
         OR t.Registrar LIKE @q OR t.Key2 LIKE @q
         OR rper.FirstName LIKE @q OR rper.LastName LIKE @q
         OR (${REGISTRAR_NAME_EXPR}) LIKE @q)`
        : `(t.Title LIKE @q OR CAST(t.Id AS nvarchar(30)) LIKE @q
         OR t.Registrar LIKE @q OR t.Key2 LIKE @q)`
    : `(1=1)`;

  const joinSql = needsRegistrarJoin ? REGISTRAR_JOINS : "";

  const whereTail = `
    AND ${searchClause}
    ${approvedClause}
    ${dateClause}
    ${bankClause}
    ${peopleClause}
    ${registrarClause}
    ${typeClause}
    ${idClause}
  `;

  const hasFilters = !!(
    q ||
    registrar ||
    (effectiveTypeIds && effectiveTypeIds.length) ||
    dateFrom ||
    dateTo ||
    opts.hasBank ||
    opts.hasPeopleList ||
    approvedOnly ||
    draftOnly ||
    !!(idList && idList.length)
  );

  const pool = await getReadPool();
  const types = await getSqlTypes();
  const baseBind = {
    q,
    dateFrom,
    dateTo,
    typeId: null as number | null,
    typeIdText: null as string | null,
    registrar,
    draftOwnerUserId,
    exactId,
  };

  type ListRow = {
    Id: number;
    Title: string | null;
    Date: string | null;
    Registrar: string | null;
    RegistrarName: string | null;
    RegistrationDateTime: string | null;
    Key1: string | null;
    Key2: string | null;
    Key3: string | null;
    payedRows: number;
    supplyCount: number;
    writtenToMain: number;
  };

  const fromTxn = `
      FROM dbo.MakeOverTransactions t WITH (NOLOCK)
      ${supplyApplySql}
      ${joinSql}
      WHERE (1=1)
      ${whereTail}
    `;

  // Header-only page (like mostamari). Exact PayedMakeOvers COUNT is on-demand via /stats.
  const listSql = `
    ;WITH page_ids AS (
      SELECT t.Id
      ${fromTxn}
      ORDER BY t.Id DESC
      OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY
    )
    SELECT
      t.Id, t.Title, t.Date, t.Registrar, t.RegistrationDateTime,
      t.Key1, t.Key2, t.Key3,
      (${REGISTRAR_NAME_EXPR}) AS RegistrarName,
      0 AS payedRows,
      0 AS supplyCount,
      CASE WHEN EXISTS (
        SELECT 1 FROM dbo.PayedMakeOvers px WITH (NOLOCK)
        WHERE px.TransactionId = t.Id
      ) THEN 1 ELSE 0 END AS writtenToMain
    FROM page_ids pid
    INNER JOIN dbo.MakeOverTransactions t WITH (NOLOCK) ON t.Id = pid.Id
    ${REGISTRAR_JOINS}
    ORDER BY t.Id DESC
  `;

  const countSql = `
      SELECT COUNT_BIG(*) AS total
      FROM dbo.MakeOverTransactions t WITH (NOLOCK)
      ${supplyApplySql}
      ${joinSql}
      WHERE (1=1)
      ${whereTail}
    `;

  const LIST_TIMEOUT_MS = 45_000;
  const COUNT_TIMEOUT_MS = 25_000;

  function withQueryTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(
        () =>
          reject(
            new Error(
              `${label} بیش از ${Math.round(ms / 1000)} ثانیه طول کشید — فیلتر را ساده‌تر کنید یا هدف دیتابیس را عوض کنید`,
            ),
          ),
        ms,
      );
      p.then(
        (v) => {
          clearTimeout(timer);
          resolve(v);
        },
        (err) => {
          clearTimeout(timer);
          reject(err);
        },
      );
    });
  }

  const runList = async (p: number) => {
    const listReq = pool.request();
    bindListParams(listReq, types, {
      ...baseBind,
      offset: (p - 1) * pageSize,
      pageSize,
    });
    const rs = await withQueryTimeout(
      listReq.query(listSql),
      LIST_TIMEOUT_MS,
      "بارگذاری لیست تراکنش‌ها",
    );
    return rs.recordset as ListRow[];
  };

  const runCountExact = async () => {
    const countReq = pool.request();
    bindListParams(countReq, types, baseBind);
    return Number(
      (
        await withQueryTimeout(
          countReq.query(countSql),
          COUNT_TIMEOUT_MS,
          "شمارش تراکنش‌ها",
        )
      ).recordset[0]?.total || 0,
    );
  };

  const runCountApprox = async () => {
    try {
      const approx = await pool.request().query(`
        SELECT CAST(SUM(rows) AS bigint) AS total
        FROM sys.partitions WITH (NOLOCK)
        WHERE object_id = OBJECT_ID(N'dbo.MakeOverTransactions')
          AND index_id IN (0, 1)
      `);
      return Number(approx.recordset[0]?.total || 0);
    } catch {
      return 0;
    }
  };

  const estimateFromPage = (pageRows: ListRow[], p: number) =>
    pageRows.length < pageSize
      ? (p - 1) * pageSize + pageRows.length
      : p * pageSize + 1;

  // List + count in parallel (mostamari-style latency); count fails soft.
  // Draft count is a header scan plus NOT EXISTS on the main table (tens of ms).
  // Estimating total as pageSize+1 whenever the page is full adds a pager page
  // on every next click, even when the real draft total is already known.
  let rows: ListRow[];
  let total: number;
  if (!hasFilters) {
    const [pageRows, approxTotal] = await Promise.all([
      runList(page),
      runCountApprox(),
    ]);
    rows = pageRows;
    total = approxTotal || estimateFromPage(pageRows, page);
  // ACL/type-filtered Yarane counts can scan a large PayedMakeOvers cohort; keep
  // the list responsive and use the same estimate as the count-timeout path.
  // Draft mode still needs the exact total so the pager does not grow.
  } else if (!draftOnly && effectiveTypeIds?.length) {
    const pageRows = await runList(page);
    rows = pageRows;
    total = estimateFromPage(pageRows, page);
  } else {
    const [pageRows, counted] = await Promise.all([
      runList(page),
      runCountExact().catch(() => -1),
    ]);
    rows = pageRows;
    total = counted >= 0 ? counted : estimateFromPage(pageRows, page);
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize) || 1);
  const safePage = Math.min(page, totalPages);

  if (total > 0 && page > totalPages) {
    rows = await runList(safePage);
  }

  const items: ArmaghanTxnListItem[] = rows.map((r) => {
    // Stage from keys only — payedRows COUNT is lazy (/stats) so list stays fast.
    const key2 = r.Key2;
    const key3 = r.Key3;
    const hasList = !!(key2 && String(key2).trim() && String(key2).trim() !== "0");
    const inferred = inferStage({
      payedRows: hasList ? 1 : 0,
      Key2: key2,
      Key3: key3,
    });
    const reg = (r.Registrar as string | null) || null;
    const registrarName = r.RegistrarName
      ? String(r.RegistrarName).trim() || null
      : null;
    const titleFa = formatTxnTitleFa(r.Title);
    return {
      Id: Number(r.Id),
      Title: titleFa === "—" ? r.Title : titleFa,
      Date: r.Date,
      Registrar: reg,
      RegistrarName: registrarName,
      RegistrarLabel: resolveRegistrarLabel(reg, registrarName),
      RegistrationDateTime: r.RegistrationDateTime,
      Key1: r.Key1,
      Key2: r.Key2,
      Key3: r.Key3,
      payedRows: 0,
      payedRowsExact: false,
      supplyCount: 0,
      writtenToMain: Number(r.writtenToMain) === 1,
      ...inferred,
    };
  });

  return {
    items,
    total,
    page: safePage,
    pageSize,
    totalPages,
  };
}

/** Lab-only: Definitions table + DefinitionId column both present. */
function definitionTypeMatchSql(caps: DbSchemaCaps) {
  return caps.hasMakeOverDefinitions && caps.hasTxnDefinitionId;
}

/** In fast mode, defer exact payment totals; the review summary loads them later. */
export async function loadYaraneWizardTxn(
  id: number,
  opts?: { fast?: boolean },
) {
  const pool = await getReadPool();
  const caps = await getSchemaCaps();
  const req = pool.request();
  req.input("id", sql.BigInt, id);

  const payedProbe = opts?.fast
    ? `
      OUTER APPLY (
        SELECT TOP (1)
          p.TransactionId AS ExistingTransactionId,
          p.MakeOverSupplyLocationId AS FirstSupplyId
        FROM dbo.PayedMakeOvers AS p WITH (NOLOCK)
        WHERE p.TransactionId = t.Id
      ) AS payProbe`
    : "";
  const hasPayedExpr = opts?.fast
    ? "CASE WHEN payProbe.ExistingTransactionId IS NULL THEN 0 ELSE 1 END"
    : `CASE WHEN EXISTS (
        SELECT 1 FROM dbo.PayedMakeOvers p WITH (NOLOCK)
        WHERE p.TransactionId = t.Id
      ) THEN 1 ELSE 0 END`;
  const payedSupplySelect = opts?.fast
    ? ", payProbe.FirstSupplyId AS FirstPayedSupply"
    : "";

  const defSelect = definitionTypeMatchSql(caps)
    ? `
      t.DefinitionId,
      d.SupplyLocationId AS DefinitionSupplyLocationId`
    : `
      CAST(NULL AS int) AS DefinitionId,
      CAST(NULL AS int) AS DefinitionSupplyLocationId`;
  const defJoin = definitionTypeMatchSql(caps)
    ? `LEFT JOIN dbo.MakeOverDefinitions d WITH (NOLOCK) ON d.Id = t.DefinitionId`
    : "";

  const hdr = await req.query(`
    SELECT
      t.Id, t.Title, t.Date, t.Description, t.Registrar,
      t.Key1, t.Key2, t.Key3,
      ${defSelect},
      ${hasPayedExpr} AS hasPayed
      ${payedSupplySelect}
    FROM dbo.MakeOverTransactions t WITH (NOLOCK)
    ${defJoin}
    ${payedProbe}
    WHERE t.Id = @id
  `);
  const h = hdr.recordset[0];
  if (!h) return null;

  const hasPayed = Number(h.hasPayed || 0) === 1;
  let payedRows = 0;
  let supplyCount = 0;
  let subsidySum = 0;
  let supplyFromCalc: number | null =
    opts?.fast && h.FirstPayedSupply != null
      ? Number(h.FirstPayedSupply)
      : null;

  if (hasPayed && !opts?.fast) {
    const aggReq = pool.request();
    aggReq.input("id", sql.Int, id);
    const agg = await aggReq.query(`
      SELECT
        COUNT_BIG(*) AS payedRows,
        COUNT(DISTINCT MakeOverSupplyLocationId) AS supplyCount,
        -- Match ListExporMarakez / دیسکت Money (UniverseSubsidy only)
        SUM(CONVERT(bigint, ISNULL(UniverseSubsidy,0))) AS subsidySum,
        MIN(MakeOverSupplyLocationId) AS anySupply
      FROM dbo.PayedMakeOvers WITH (NOLOCK)
      WHERE TransactionId = @id
    `);
    const a = agg.recordset[0] || {};
    payedRows = Number(a.payedRows || 0);
    supplyCount = Number(a.supplyCount || 0);
    subsidySum = Number(a.subsidySum || 0);
    if (a.anySupply != null) supplyFromCalc = Number(a.anySupply);
  }

  // Draft calc (PAYDISK_CALC_DRAFT): treat draft pay rows as calculated so
  // wizard reopen lands on report and steps 4/5 show done.
  if (payedRows === 0 && !opts?.fast) {
    try {
      const dReq = pool.request();
      dReq.input("id", sql.Int, id);
      const dAgg = await dReq.query(`
        SELECT
          COUNT_BIG(*) AS payedRows,
          COUNT(DISTINCT MakeOverSupplyLocationId) AS supplyCount,
          SUM(CONVERT(bigint, ISNULL(UniverseSubsidy, 0))) AS subsidySum,
          MIN(MakeOverSupplyLocationId) AS anySupply
        FROM dbo.PayedMakeOvers_Draft WITH (NOLOCK)
        WHERE TransactionId = @id
      `);
      const a = dAgg.recordset[0] || {};
      const dRows = Number(a.payedRows || 0);
      if (dRows > 0) {
        payedRows = dRows;
        supplyCount = Number(a.supplyCount || 0);
        subsidySum = Number(a.subsidySum || 0);
        if (a.anySupply != null) supplyFromCalc = Number(a.anySupply);
      }
    } catch {
      /* draft table may be absent on some hosts */
    }
  }
  if (opts?.fast && hasPayed) payedRows = 1;

  // Key1 is often a GUID in Armaghan — only treat pure numeric supply codes.
  const key1Raw = String(h.Key1 || "").trim();
  const key1Num = /^\d{1,6}$/.test(key1Raw) ? Number(key1Raw) : NaN;
  const supplyFromKey1 =
    Number.isFinite(key1Num) && key1Num > 0 ? key1Num : null;
  const supplyFromDef =
    h.DefinitionSupplyLocationId != null
      ? Number(h.DefinitionSupplyLocationId)
      : null;

  let supplyFromDesc: number | null = null;
  const desc = h.Description != null ? String(h.Description).trim() : "";
  const title = h.Title != null ? String(h.Title).trim() : "";
  /** All `#id` tokens from Description (multi-supply create). */
  const supplyIdsFromDesc: number[] = [];
  {
    const seen = new Set<number>();
    for (const m of desc.matchAll(/#\s*(\d{1,6})\b/g)) {
      const n = Number(m[1]);
      if (!Number.isFinite(n) || n <= 0 || seen.has(n)) continue;
      seen.add(n);
      supplyIdsFromDesc.push(n);
    }
  }
  if (!supplyFromCalc && !supplyFromKey1 && !supplyFromDef) {
    // Prefer explicit "#2 · …" written by the wizard — never invent junk ids
    // like HQ #102 («یارانه») via reverse LIKE on short titles.
    if (supplyIdsFromDesc.length) {
      supplyFromDesc = supplyIdsFromDesc[0]!;
    }
    for (const needle of [desc, title]) {
      if (supplyFromDesc != null) break;
      if (!needle) continue;
      const hash = needle.match(/#\s*(\d{1,6})\b/);
      if (hash) {
        const n = Number(hash[1]);
        if (Number.isFinite(n) && n > 0) {
          supplyFromDesc = n;
          break;
        }
      }
    }
    if (supplyFromDesc == null) {
      for (const needle of [desc, title].filter(Boolean)) {
        const exactReq = pool.request();
        exactReq.input("needle", sql.NVarChar, needle);
        const exact = await exactReq.query(`
          SELECT TOP 1 MakeOverSupplyLocationId AS Id
          FROM dbo.MakeOverSupplyLocation WITH (NOLOCK)
          WHERE LTRIM(RTRIM(MakeOverSupplyLocationTitle)) = LTRIM(RTRIM(@needle))
            AND LEN(LTRIM(RTRIM(MakeOverSupplyLocationTitle))) >= 8
        `);
        if (exact.recordset[0]?.Id != null) {
          supplyFromDesc = Number(exact.recordset[0].Id);
          break;
        }
        if (needle.length < 16) continue;
        const fuzzyReq = pool.request();
        fuzzyReq.input("needle", sql.NVarChar, needle);
        // Only "supply title contained in needle" with long titles — never
        // needle contained in a short HQ title (that mapped «یارانه» → 102).
        const fuzzy = await fuzzyReq.query(`
          SELECT TOP 1 MakeOverSupplyLocationId AS Id
          FROM dbo.MakeOverSupplyLocation WITH (NOLOCK)
          WHERE LEN(LTRIM(RTRIM(MakeOverSupplyLocationTitle))) >= 12
            AND LTRIM(RTRIM(@needle)) LIKE N'%' + LTRIM(RTRIM(MakeOverSupplyLocationTitle)) + N'%'
          ORDER BY LEN(MakeOverSupplyLocationTitle) DESC
        `);
        if (fuzzy.recordset[0]?.Id != null) {
          supplyFromDesc = Number(fuzzy.recordset[0].Id);
          break;
        }
      }
    }
  }

  const dateRaw = h.Date;
  let date = "";
  if (dateRaw) {
    const d = new Date(String(dateRaw));
    date = !Number.isNaN(d.getTime())
      ? d.toISOString().slice(0, 10)
      : String(dateRaw).slice(0, 10);
  }

  return {
    trId: Number(h.Id),
    title: (h.Title as string | null) || null,
    date,
    description: desc || null,
    key1: (h.Key1 as string | null) || null,
    key2: (h.Key2 as string | null) || null,
    key3: (h.Key3 as string | null) || null,
    supplyLocationId:
      supplyFromCalc || supplyFromDef || supplyFromKey1 || supplyFromDesc,
    supplyLocationIds: supplyIdsFromDesc.length
      ? supplyIdsFromDesc
      : supplyFromCalc || supplyFromDef || supplyFromKey1 || supplyFromDesc
        ? [
            Number(
              supplyFromCalc ||
                supplyFromDef ||
                supplyFromKey1 ||
                supplyFromDesc,
            ),
          ]
        : [],
    payedRows,
    supplyCount,
    subsidySum,
    approved: !!(h.Key2 && String(h.Key2).trim()) || hasPayed,
  };
}

export async function getArmaghanTransactionDetail(
  id: number,
  opts?: { samplePage?: number; samplePageSize?: number },
) {
  const pool = await getReadPool();
  const caps = await getSchemaCaps();
  const samplePage = Math.max(1, Number(opts?.samplePage) || 1);
  const samplePageSize = Math.min(50, Math.max(5, Number(opts?.samplePageSize) || 15));
  const sampleOffset = (samplePage - 1) * samplePageSize;
  const txnReq = pool.request();
  txnReq.input("id", sql.BigInt, id);

  const defSelect = definitionTypeMatchSql(caps)
    ? `
      t.DefinitionId,
      d.Code AS DefinitionCode,
      d.Title AS DefinitionTitle,
      d.SupplyLocationId AS DefinitionSupplyLocationId,
      d.CreatedDateTime AS DefinitionCreatedDateTime`
    : `
      CAST(NULL AS int) AS DefinitionId,
      CAST(NULL AS nvarchar(50)) AS DefinitionCode,
      CAST(NULL AS nvarchar(200)) AS DefinitionTitle,
      CAST(NULL AS int) AS DefinitionSupplyLocationId,
      CAST(NULL AS datetime2) AS DefinitionCreatedDateTime`;

  const defJoin = definitionTypeMatchSql(caps)
    ? `LEFT JOIN dbo.MakeOverDefinitions d ON d.Id = t.DefinitionId`
    : "";

  const txn = await txnReq.query(`
    SELECT
      t.Id, t.Title, t.Date, t.Acceptor, t.Description, t.Registrar, t.RegistrationDateTime,
      t.Key1, t.Key2, t.Key3,
      ${defSelect},
      (${REGISTRAR_NAME_EXPR}) AS RegistrarName
    FROM dbo.MakeOverTransactions t
    ${REGISTRAR_JOINS}
    ${defJoin}
    WHERE t.Id = @id
  `);
  const header = txn.recordset[0];
  if (!header) return null;

  const payedReq = pool.request();
  payedReq.input("id", sql.Int, id);
  const payedAgg = await payedReq.query(`
    SELECT
      COUNT(*) AS payedRows,
      COUNT(DISTINCT MakeOverSupplyLocationId) AS supplyCount,
      -- Match ListExporMarakez / دیسکت Money (UniverseSubsidy only)
      SUM(CONVERT(bigint, ISNULL(UniverseSubsidy,0))) AS subsidySum,
      MIN(FromDate) AS minFromDate,
      MAX(FromDate) AS maxFromDate
    FROM dbo.PayedMakeOvers
    WHERE TransactionId = @id
  `);

  const suppliesReq = pool.request();
  suppliesReq.input("id", sql.Int, id);
  const supplies = await suppliesReq.query(`
    SELECT TOP 40
      p.MakeOverSupplyLocationId AS Id,
      ISNULL(s.MakeOverSupplyLocationTitle, N'(نامشخص)') AS Title,
      ISNULL(s.MakeOverSuplyLocationKeyword, N'') AS Keyword,
      COUNT(*) AS cnt
    FROM dbo.PayedMakeOvers p
    LEFT JOIN dbo.MakeOverSupplyLocation s
      ON s.MakeOverSupplyLocationId = p.MakeOverSupplyLocationId
    WHERE p.TransactionId = @id
    GROUP BY p.MakeOverSupplyLocationId, s.MakeOverSupplyLocationTitle, s.MakeOverSuplyLocationKeyword
    ORDER BY COUNT(*) DESC
  `);

  const sampleReq = pool.request();
  sampleReq.input("id", sql.Int, id);
  sampleReq.input("offset", sql.Int, sampleOffset);
  sampleReq.input("pageSize", sql.Int, samplePageSize);
  const sample = await sampleReq.query(`
    SELECT
      p.Id, p.PersonId, p.CenterId, p.MakeOverSupplyLocationId,
      p.LocalSubsidy, p.UniverseSubsidy, p.NewUniversalSubsidy,
      p.FromDate, p.CenterAccount, p.IsNoName, p.IsSpecial
    FROM dbo.PayedMakeOvers p
    WHERE p.TransactionId = @id
    ORDER BY p.Id DESC
    OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY
  `);

  const agg = payedAgg.recordset[0] || { payedRows: 0, supplyCount: 0 };
  const inferred = inferStage({
    payedRows: Number(agg.payedRows || 0),
    Key2: (header.Key2 as string | null) ?? null,
    Key3: (header.Key3 as string | null) ?? null,
  });

  const stageIndex = ARMAGHAN_STAGES.findIndex((s) => s.id === inferred.stage);

  const defTitle = (header.DefinitionTitle as string | null) || null;
  const defCode = (header.DefinitionCode as string | null) || null;
  const rawDesc = (header.Description as string | null) || null;
  const description =
    rawDesc && String(rawDesc).trim()
      ? rawDesc
      : defTitle
        ? `تعریف: ${defTitle}${defCode ? ` (${defCode})` : ""}`
        : null;

  const registrarId = (header.Registrar as string | null) || null;
  const registrarName = header.RegistrarName
    ? String(header.RegistrarName).trim() || null
    : null;

  const rawTitle = (header.Title as string | null) || defTitle;
  const titleFa = formatTxnTitleFa(rawTitle);

  return {
    header: {
      Id: Number(header.Id),
      Title: titleFa === "—" ? rawTitle : titleFa,
      Date: header.Date as string | null,
      Acceptor: (header.Acceptor as string | null) || null,
      Description: description,
      Registrar: registrarId,
      RegistrarName: registrarName,
      RegistrarLabel: resolveRegistrarLabel(registrarId, registrarName),
      RegistrationDateTime:
        (header.RegistrationDateTime as string | null) ||
        (header.DefinitionCreatedDateTime as string | null) ||
        null,
      Key1: (header.Key1 as string | null) || null,
      Key2: (header.Key2 as string | null) || null,
      Key3: (header.Key3 as string | null) || null,
      DefinitionId: header.DefinitionId != null ? Number(header.DefinitionId) : null,
      DefinitionTitle: defTitle,
      DefinitionSupplyLocationId:
        header.DefinitionSupplyLocationId != null
          ? Number(header.DefinitionSupplyLocationId)
          : null,
    },
    aggregates: {
      payedRows: Number(agg.payedRows || 0),
      supplyCount: Number(agg.supplyCount || 0),
      subsidySum: Number(agg.subsidySum || 0),
      minFromDate: agg.minFromDate ?? null,
      maxFromDate: agg.maxFromDate ?? null,
    },
    supplies: supplies.recordset as Array<{
      Id: number;
      Title: string;
      Keyword: string;
      cnt: number;
    }>,
    sampleRows: sample.recordset as Record<string, unknown>[],
    samplePage,
    samplePageSize,
    sampleTotal: Number(agg.payedRows || 0),
    sampleTotalPages: Math.max(
      1,
      Math.ceil(Number(agg.payedRows || 0) / samplePageSize),
    ),
    ...inferred,
    reachedStepIndex: Math.max(0, stageIndex),
    stages: ARMAGHAN_STAGES,
    readonly: true as const,
    note: "",
  };
}

export type ManagerVerdict =
  | "block_finance"
  | "ready_finance"
  | "registered_only"
  | "inconsistent"
  | "bank_done";

/** Per-transaction manager deviation checks (SELECT only). */
export async function getTransactionDeviations(id: number) {
  const detail = await getArmaghanTransactionDetail(id);
  if (!detail) return null;

  const hasCalc = detail.aggregates.payedRows > 0;
  const hasList = filled(detail.header.Key2);
  const hasBank = filled(detail.header.Key3);
  const supplyTitle = detail.supplies[0]?.Title || null;
  const supplyId = detail.supplies[0]?.Id ?? null;

  let verdict: ManagerVerdict = "registered_only";
  let verdictFa = "فقط ثبت شده";
  let recommendation = "هنوز محاسبه انجام نشده. ابتدا مرحله محاسبه را اجرا کنید.";

  if (hasCalc && !hasList) {
    verdict = "block_finance";
    verdictFa = "مسدود برای مالی — محاسبه بدون لیست";
    recommendation =
      "یارانه فقط بعد از تهیه لیست افراد به مالی داده می‌شود. الان محاسبه شده ولی لیست خالی است → به مالی تحویل ندهید؛ اول «تهیه لیست افراد» را انجام دهید.";
  } else if (hasList && !hasCalc) {
    verdict = "inconsistent";
    verdictFa = "ناسازگاری داده — لیست بدون محاسبه";
    recommendation =
      "لیست افراد پر است ولی ردیف محاسبه صفر است. قبل از هر اقدام مالی منبع داده را بررسی کنید.";
  } else if (hasList && hasCalc && hasBank) {
    verdict = "bank_done";
    verdictFa = "لیست + دیسکت بانک آماده";
    recommendation =
      "لیست افراد و دیسکت بانک هر دو آماده‌اند. ادامه معمولاً با واحد مالی است.";
  } else if (hasList && hasCalc) {
    verdict = "ready_finance";
    verdictFa = "آماده تحویل به واحد مالی";
    recommendation =
      "محاسبه و لیست افراد آماده‌اند. فایل/وضعیت را به مالی بسپارید. دیسکت بانک اختیاری است.";
  }

  const checks = [
    {
      id: "registered",
      title: "۱) تراکنش ثبت شده",
      ok: true,
      detail: `#${detail.header.Id} · ${detail.header.Title || "بدون عنوان"} · تاریخ ${formatFaDate(detail.header.Date)}`,
      severity: "info" as const,
    },
    {
      id: "type_supply",
      title: "۲) نوع / محل تأمین",
      ok: detail.supplies.length > 0,
      detail:
        detail.supplies.length > 0
          ? `SupplyLocationId=${supplyId} · ${supplyTitle} · ${detail.aggregates.supplyCount} محل`
          : "محل تأمین از روی PayedMakeOvers قابل استنباط نیست (هنوز محاسبه نشده)",
      severity: (detail.supplies.length > 0 ? "info" : "warn") as
        | "info"
        | "warn"
        | "critical",
    },
    {
      id: "calculated",
      title: "۳) محاسبه (PayedMakeOvers)",
      ok: hasCalc,
      detail: hasCalc
        ? `${detail.aggregates.payedRows.toLocaleString("en-US")} ردیف · جمع تقریبی یارانه ${detail.aggregates.subsidySum.toLocaleString("en-US")}`
        : "ردیفی در PayedMakeOvers نیست",
      severity: (hasCalc ? "info" : "warn") as "info" | "warn" | "critical",
    },
    {
      id: "list_key2",
      title: "۴) لیست افراد",
      ok: hasList,
      detail: hasList ? String(detail.header.Key2) : "لیست افراد خالی است",
      severity: (hasList ? "info" : hasCalc ? "critical" : "warn") as
        | "info"
        | "warn"
        | "critical",
    },
    {
      id: "calc_without_list",
      title: "انحراف: محاسبه بدون لیست",
      ok: !(hasCalc && !hasList),
      detail:
        hasCalc && !hasList
          ? "بحرانی — تا لیست افراد پر نشود نباید به مالی برود"
          : "مشکل نیست",
      severity: "critical" as const,
    },
    {
      id: "list_without_calc",
      title: "انحراف: لیست بدون محاسبه",
      ok: !(hasList && !hasCalc),
      detail:
        hasList && !hasCalc
          ? "لیست افراد با ردیف‌های محاسبه هم‌خوان نیست"
          : "مشکل نیست",
      severity: "warn" as const,
    },
    {
      id: "ready_finance",
      title: "۵) آماده تحویل مالی؟",
      ok: hasList && hasCalc,
      detail:
        hasList && hasCalc
          ? "بله — لیست آماده؛ ادامه با واحد مالی"
          : "خیر — شرایط تحویل برقرار نیست",
      severity: "info" as const,
    },
    {
      id: "bank_key3",
      title: "۶) دیسکت بانک",
      ok: hasBank,
      detail: hasBank
        ? String(detail.header.Key3)
        : "خالی — اختیاری؛ معمولاً با مالی است",
      severity: "info" as const,
    },
  ];

  const managerBrief = {
    transactionId: detail.header.Id,
    title: detail.header.Title,
    date: detail.header.Date,
    verdict,
    verdictFa,
    recommendation,
    facts: [
      `شناسه ارمغان: ${detail.header.Id}`,
      `عنوان: ${detail.header.Title || "—"}`,
      `تاریخ: ${detail.header.Date || "—"}`,
      supplyTitle
        ? `محل تأمین: #${supplyId} ${supplyTitle}`
        : "محل تأمین: نامشخص",
      `ردیف محاسبه: ${detail.aggregates.payedRows.toLocaleString("en-US")}`,
      `لیست افراد: ${hasList ? String(detail.header.Key2) : "خالی"}`,
      `دیسکت بانک: ${hasBank ? String(detail.header.Key3) : "خالی"}`,
    ],
    actionsAllowedInPanel: [
      "مشاهده مراحل",
      "اجرای گزارش بازرسی",
      ...(isLabDb() ? ["محاسبه", "علامت لیست / بانک"] : []),
    ],
    actionsForbiddenInPanel: ["تحویل به مالی بدون لیست"],
  };

  return {
    transactionId: id,
    deviations: detail.deviations,
    checks,
    managerBrief,
    readonly: true as const,
  };
}
