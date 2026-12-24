/**
 * Browse and resolve Moheb error rows stored in dbo.PayedMohebReturn.
 */
import {
  ensureActiveTarget,
  getReadPool,
  getSqlTypes,
  getWritePool,
} from "@/lib/db/pool";
import { targetAllowsWrites } from "@/lib/db/config";
import {
  ensureMohebReturnSchema,
  type MohebFamily,
} from "@/lib/lab/moheb-return";

export const MOHEB_RETURN_PAGE_SIZE = 10;

export type MohebReturnFilters = {
  q?: string;
  family?: MohebFamily | "";
  transactionId?: number | null;
  nid?: string;
  sheba?: string;
  firstName?: string;
  lastName?: string;
  errorText?: string;
  matched?: "" | "yes" | "no";
  resolveStatus?: "" | "open" | "resolved";
  dateFrom?: string;
  dateTo?: string;
};

export type MohebReturnReportRow = {
  id: number;
  family: MohebFamily;
  transactionId: number;
  removedFromTransactionId: number;
  payRowId: number | null;
  firstName: string;
  lastName: string;
  nid: string;
  sheba: string;
  account: string;
  money: number | null;
  supplyOrCenter: string;
  errorText: string;
  matched: boolean;
  label: string;
  resolveStatus: string;
  resolveNote: string;
  resolvedBy: string;
  uploadedAt: string | null;
};

function str(v: unknown): string {
  if (v == null) return "";
  return String(v).trim();
}

function num(v: unknown): number | null {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function isoDateTime(v: unknown): string | null {
  if (v == null || v === "") return null;
  if (v instanceof Date && !Number.isNaN(v.getTime())) return v.toISOString();
  return String(v);
}

async function tableReady(): Promise<boolean> {
  await ensureActiveTarget();
  const pool = await getReadPool();
  const rs = await pool.request().query(`
    SELECT CASE WHEN OBJECT_ID(N'dbo.PayedMohebReturn', N'U') IS NOT NULL THEN 1 ELSE 0 END AS ok
  `);
  return Number(rs.recordset[0]?.ok) === 1;
}

async function hasResolveColumns(): Promise<boolean> {
  const pool = await getReadPool();
  const rs = await pool.request().query(`
    SELECT CASE WHEN COL_LENGTH(N'dbo.PayedMohebReturn', N'ResolveStatus') IS NULL THEN 0 ELSE 1 END AS ok
  `);
  return Number(rs.recordset[0]?.ok) === 1;
}

async function hasRemovedFromColumn(): Promise<boolean> {
  const pool = await getReadPool();
  const rs = await pool.request().query(`
    SELECT CASE WHEN COL_LENGTH(N'dbo.PayedMohebReturn', N'RemovedFromTransactionId') IS NULL THEN 0 ELSE 1 END AS ok
  `);
  return Number(rs.recordset[0]?.ok) === 1;
}

export function parseMohebReturnFilters(sp: URLSearchParams): MohebReturnFilters {
  const familyRaw = (sp.get("family") || "").trim().toLowerCase();
  const matchedRaw = (sp.get("matched") || "").trim();
  const statusRaw = (sp.get("resolveStatus") || "").trim();
  const tr = Number(sp.get("transactionId") || 0);
  return {
    q: (sp.get("q") || "").trim() || undefined,
    family: familyRaw === "yarane" || familyRaw === "mostamari" ? familyRaw : "",
    transactionId: Number.isFinite(tr) && tr > 0 ? tr : null,
    nid: (sp.get("nid") || "").trim() || undefined,
    sheba: (sp.get("sheba") || "").trim() || undefined,
    firstName: (sp.get("firstName") || "").trim() || undefined,
    lastName: (sp.get("lastName") || "").trim() || undefined,
    errorText: (sp.get("errorText") || "").trim() || undefined,
    matched: matchedRaw === "yes" || matchedRaw === "no" ? matchedRaw : "",
    resolveStatus:
      statusRaw === "open" || statusRaw === "resolved" ? statusRaw : "",
    dateFrom: (sp.get("dateFrom") || "").trim() || undefined,
    dateTo: (sp.get("dateTo") || "").trim() || undefined,
  };
}

function bindFilters(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  req: any,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  sql: any,
  f: MohebReturnFilters,
  resolveReady: boolean,
  removedFromReady: boolean,
): string {
  const parts = ["1=1"];
  if (f.q) {
    req.input("q", sql.NVarChar, `%${f.q}%`);
    parts.push(`(
      CAST(TransactionId AS nvarchar(20)) LIKE @q
      ${removedFromReady ? "OR CAST(RemovedFromTransactionId AS nvarchar(20)) LIKE @q" : ""}
      OR ISNULL(NID, N'') LIKE @q
      OR ISNULL(Sheba, N'') LIKE @q
      OR ISNULL(AccountNumber, N'') LIKE @q
      OR ISNULL(FirstName, N'') LIKE @q
      OR ISNULL(LastName, N'') LIKE @q
      OR ISNULL(ErrorText, N'') LIKE @q
      OR ISNULL(Label, N'') LIKE @q
    )`);
  }
  if (f.family) {
    req.input("family", sql.NVarChar, f.family);
    parts.push("Family = @family");
  }
  if (f.transactionId) {
    req.input("trId", sql.Int, f.transactionId);
    parts.push(
      removedFromReady
        ? "(TransactionId = @trId OR RemovedFromTransactionId = @trId)"
        : "TransactionId = @trId",
    );
  }
  if (f.nid) {
    req.input("nid", sql.NVarChar, `%${f.nid}%`);
    parts.push("ISNULL(NID, N'') LIKE @nid");
  }
  if (f.sheba) {
    req.input("sheba", sql.NVarChar, `%${f.sheba}%`);
    parts.push("(ISNULL(Sheba, N'') LIKE @sheba OR ISNULL(AccountNumber, N'') LIKE @sheba)");
  }
  if (f.firstName) {
    req.input("firstName", sql.NVarChar, `%${f.firstName}%`);
    parts.push("ISNULL(FirstName, N'') LIKE @firstName");
  }
  if (f.lastName) {
    req.input("lastName", sql.NVarChar, `%${f.lastName}%`);
    parts.push("ISNULL(LastName, N'') LIKE @lastName");
  }
  if (f.errorText) {
    req.input("errorText", sql.NVarChar, `%${f.errorText}%`);
    parts.push("ISNULL(ErrorText, N'') LIKE @errorText");
  }
  if (f.matched === "yes") parts.push("Matched = 1");
  if (f.matched === "no") parts.push("Matched = 0");
  if (resolveReady && f.resolveStatus === "open") {
    parts.push("ISNULL(ResolveStatus, N'open') <> N'resolved'");
  }
  if (resolveReady && f.resolveStatus === "resolved") {
    parts.push("ResolveStatus = N'resolved'");
  }
  if (f.dateFrom && /^\d{4}-\d{2}-\d{2}$/.test(f.dateFrom)) {
    req.input("dateFrom", sql.NVarChar, f.dateFrom);
    parts.push("UploadedAt >= CAST(@dateFrom AS datetime)");
  }
  if (f.dateTo && /^\d{4}-\d{2}-\d{2}$/.test(f.dateTo)) {
    req.input("dateTo", sql.NVarChar, f.dateTo);
    parts.push("UploadedAt < DATEADD(day, 1, CAST(@dateTo AS datetime))");
  }
  return parts.join(" AND ");
}

function mapRow(r: Record<string, unknown>): MohebReturnReportRow {
  const family = String(r.Family || "") === "yarane" ? "yarane" : "mostamari";
  return {
    id: Number(r.Id) || 0,
    family,
    transactionId: Number(r.TransactionId) || 0,
    removedFromTransactionId: Number(r.RemovedFromTransactionId) || 0,
    payRowId: num(r.PayRowId),
    firstName: str(r.FirstName),
    lastName: str(r.LastName),
    nid: str(r.NID),
    sheba: str(r.Sheba),
    account: str(r.AccountNumber),
    money: num(r.Money),
    supplyOrCenter: str(r.SupplyOrCenter),
    errorText: str(r.ErrorText),
    matched: !!r.Matched,
    label: str(r.Label),
    resolveStatus: str(r.ResolveStatus) || "open",
    resolveNote: str(r.ResolveNote),
    resolvedBy: str(r.ResolvedBy),
    uploadedAt: isoDateTime(r.UploadedAt),
  };
}

export async function browseMohebReturns(opts: {
  page?: number;
  pageSize?: number;
  filters?: MohebReturnFilters;
}) {
  const pageSize = Math.min(
    100,
    Math.max(1, opts.pageSize || MOHEB_RETURN_PAGE_SIZE),
  );
  const page = Math.max(1, opts.page || 1);
  const offset = (page - 1) * pageSize;
  if (!(await tableReady())) {
    return { ok: true as const, rows: [], page, pageSize, total: 0, totalPages: 1 };
  }
  if (targetAllowsWrites()) {
    await ensureMohebReturnSchema().catch(() => {
      /* read path still works before the resolve columns exist */
    });
  }
  const resolveReady = await hasResolveColumns();
  const removedFromReady = await hasRemovedFromColumn();
  const pool = await getReadPool();
  const sql = await getSqlTypes();
  const countReq = pool.request();
  const pageReq = pool.request();
  const where = bindFilters(
    countReq,
    sql,
    opts.filters || {},
    resolveReady,
    removedFromReady,
  );
  bindFilters(pageReq, sql, opts.filters || {}, resolveReady, removedFromReady);
  pageReq.input("offset", sql.Int, offset);
  pageReq.input("pageSize", sql.Int, pageSize);
  const resolveSelect = resolveReady
    ? "ResolveStatus, ResolveNote, ResolvedBy"
    : "CAST(N'open' AS nvarchar(20)) AS ResolveStatus, CAST(NULL AS nvarchar(400)) AS ResolveNote, CAST(NULL AS nvarchar(100)) AS ResolvedBy";
  const removedFromSelect = removedFromReady
    ? "RemovedFromTransactionId"
    : "CAST(NULL AS int) AS RemovedFromTransactionId";
  const [countRs, rs] = await Promise.all([
    countReq.query(`
      SELECT COUNT_BIG(1) AS Total
      FROM dbo.PayedMohebReturn WITH (NOLOCK)
      WHERE ${where}
    `),
    pageReq.query(`
      SELECT
        Id, Family, TransactionId, ${removedFromSelect}, PayRowId, FirstName, LastName, NID, Sheba,
        AccountNumber, Money, SupplyOrCenter, ErrorText, Matched, Label, UploadedAt,
        ${resolveSelect}
      FROM dbo.PayedMohebReturn WITH (NOLOCK)
      WHERE ${where}
      ORDER BY Id DESC
      OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY
    `),
  ]);
  const total = Number(countRs.recordset[0]?.Total || 0);
  return {
    ok: true as const,
    rows: (rs.recordset as Record<string, unknown>[]).map(mapRow),
    page,
    pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / pageSize) || 1),
  };
}

async function transactionExists(family: MohebFamily, trId: number): Promise<boolean> {
  const pool = await getReadPool();
  const sql = await getSqlTypes();
  const table = family === "yarane" ? "dbo.MakeOverTransactions" : "dbo.PayedTransaction";
  const rs = await pool
    .request()
    .input("id", sql.Int, trId)
    .query(`SELECT TOP 1 Id FROM ${table} WITH (NOLOCK) WHERE Id = @id`);
  return !!rs.recordset[0];
}

export async function updateMohebReturn(opts: {
  id: number;
  transactionId?: number;
  resolveStatus?: "open" | "resolved";
  resolveNote?: string;
  actor?: string;
}): Promise<MohebReturnReportRow> {
  const id = Math.floor(Number(opts.id));
  if (!Number.isFinite(id) || id <= 0) throw new Error("شناسه برگشتی نامعتبر است");
  if (!targetAllowsWrites()) throw new Error("نوشتن برگشتی محب روی این پایگاه مجاز نیست");
  await ensureMohebReturnSchema();
  const pool = await getWritePool();
  const sql = await getSqlTypes();
  const current = await pool
    .request()
    .input("id", sql.BigInt, id)
    .query(`
      SELECT TOP 1 Id, Family, TransactionId
      FROM dbo.PayedMohebReturn
      WHERE Id = @id
    `);
  const row = current.recordset[0] as
    | { Id: number; Family: string; TransactionId: number | null }
    | undefined;
  if (!row) throw new Error("ردیف برگشتی پیدا نشد");
  const family: MohebFamily = String(row.Family) === "yarane" ? "yarane" : "mostamari";

  if (opts.transactionId != null) {
    const trId = Math.floor(Number(opts.transactionId));
    if (!Number.isFinite(trId) || trId <= 0) throw new Error("شماره تراکنش نامعتبر است");
    if (!(await transactionExists(family, trId))) {
      throw new Error(`تراکنش #${trId} برای این خانواده پیدا نشد`);
    }
    await pool
      .request()
      .input("id", sql.BigInt, id)
      .input("trId", sql.Int, trId)
      .query(`UPDATE dbo.PayedMohebReturn SET TransactionId = @trId WHERE Id = @id`);
  }

  if (opts.resolveStatus || opts.resolveNote != null) {
    const status = opts.resolveStatus === "resolved" ? "resolved" : "open";
    const note = (opts.resolveNote || "").trim().slice(0, 400);
    const req = pool.request();
    req.input("id", sql.BigInt, id);
    req.input("status", sql.NVarChar, status);
    req.input("note", sql.NVarChar, note || null);
    req.input("actor", sql.NVarChar, (opts.actor || "").slice(0, 100) || null);
    await req.query(`
      UPDATE dbo.PayedMohebReturn
      SET ResolveStatus = @status,
          ResolveNote = @note,
          ResolvedBy = CASE WHEN @status = N'resolved' THEN @actor ELSE NULL END,
          ResolvedAt = CASE WHEN @status = N'resolved' THEN SYSUTCDATETIME() ELSE NULL END
      WHERE Id = @id
    `);
  }

  const removedFromReady = await hasRemovedFromColumn();
  const saved = await pool
    .request()
    .input("id", sql.BigInt, id)
    .query(`
      SELECT
        Id, Family, TransactionId,
        ${removedFromReady ? "RemovedFromTransactionId" : "CAST(NULL AS int) AS RemovedFromTransactionId"},
        PayRowId, FirstName, LastName, NID, Sheba,
        AccountNumber, Money, SupplyOrCenter, ErrorText, Matched, Label, UploadedAt,
        ResolveStatus, ResolveNote, ResolvedBy
      FROM dbo.PayedMohebReturn
      WHERE Id = @id
    `);
  const next = saved.recordset[0] as Record<string, unknown> | undefined;
  if (!next) throw new Error("ذخیره برگشتی ناموفق بود");
  return mapRow(next);
}
