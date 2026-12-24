/**
 * Browse saved preprocess and Sayah rows, and keep each row tied to its transaction.
 */
import { getAppPool, getAppSql } from "@/lib/db/app-db";
import { ensureActiveTarget, getReadPool, getSqlTypes } from "@/lib/db/pool";
import {
  ensureShebaReviewTables,
  parseShebaReviewFamily,
  type ShebaReviewFamily,
} from "@/lib/sayah/sheba-review-store";

export const SHEBA_REVIEW_PAGE_SIZE = 10;

export type ShebaReviewKind = "preprocess" | "sayah";

export type ShebaReviewFilters = {
  q?: string;
  family?: ShebaReviewFamily | "";
  transactionId?: number | null;
  title?: string;
  nid?: string;
  sheba?: string;
  reason?: string;
  label?: string;
  stayed?: "" | "yes" | "no";
  resolveStatus?: "" | "open" | "resolved";
  dateFrom?: string;
  dateTo?: string;
};

export type ShebaReviewReportRow = {
  id: number;
  kind: ShebaReviewKind;
  family: ShebaReviewFamily | "";
  transactionId: number;
  centerId: string;
  title: string;
  rawNid: string;
  rawSheba: string;
  nid: string;
  sheba: string;
  downloadSheba: string;
  label: string;
  reason: string;
  solution: string;
  sayahMessage: string;
  stayedMismatch: boolean;
  resolveStatus: string;
  resolveNote: string;
  resolvedBy: string;
  savedAt: string | null;
  savedBy: string;
};

function str(v: unknown): string {
  if (v == null) return "";
  return String(v).trim();
}

function isoDateTime(v: unknown): string | null {
  if (v == null || v === "") return null;
  if (v instanceof Date && !Number.isNaN(v.getTime())) return v.toISOString();
  return String(v);
}

function tableFor(kind: ShebaReviewKind): string {
  return kind === "sayah" ? "dbo.SayahMismatch" : "dbo.ShebaPreprocess";
}

export function parseShebaReviewFilters(sp: URLSearchParams): ShebaReviewFilters {
  const matchedFamily = parseShebaReviewFamily(sp.get("family"));
  const statusRaw = (sp.get("resolveStatus") || "").trim();
  const stayedRaw = (sp.get("stayed") || "").trim();
  const tr = Number(sp.get("transactionId") || 0);
  return {
    q: (sp.get("q") || "").trim() || undefined,
    family: matchedFamily,
    transactionId: Number.isFinite(tr) && tr > 0 ? tr : null,
    title: (sp.get("title") || "").trim() || undefined,
    nid: (sp.get("nid") || "").trim() || undefined,
    sheba: (sp.get("sheba") || "").trim() || undefined,
    reason: (sp.get("reason") || "").trim() || undefined,
    label: (sp.get("label") || "").trim() || undefined,
    stayed: stayedRaw === "yes" || stayedRaw === "no" ? stayedRaw : "",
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
  kind: ShebaReviewKind,
  f: ShebaReviewFilters,
): string {
  const parts = ["1=1"];
  if (f.q) {
    req.input("q", sql.NVarChar, `%${f.q}%`);
    const sayahQ =
      kind === "sayah"
        ? `OR ISNULL(Label, N'') LIKE @q OR ISNULL(SayahMessage, N'') LIKE @q OR ISNULL(DownloadSheba, N'') LIKE @q`
        : "";
    parts.push(`(
      CAST(TransactionId AS nvarchar(20)) LIKE @q
      OR ISNULL(Family, N'') LIKE @q
      OR ISNULL(CenterId, N'') LIKE @q
      OR ISNULL(CenterTitle, N'') LIKE @q
      OR ISNULL(RawNid, N'') LIKE @q
      OR ISNULL(CorrectedNid, N'') LIKE @q
      OR ISNULL(RawSheba, N'') LIKE @q
      OR ISNULL(CorrectedSheba, N'') LIKE @q
      OR ISNULL(Reason, N'') LIKE @q
      OR ISNULL(Solution, N'') LIKE @q
      ${sayahQ}
    )`);
  }
  if (f.family) {
    req.input("family", sql.NVarChar, f.family);
    parts.push("Family = @family");
  }
  if (f.transactionId) {
    req.input("trId", sql.Int, f.transactionId);
    parts.push("TransactionId = @trId");
  }
  if (f.title) {
    req.input("title", sql.NVarChar, `%${f.title}%`);
    parts.push("(ISNULL(CenterTitle, N'') LIKE @title OR ISNULL(CenterId, N'') LIKE @title)");
  }
  if (f.nid) {
    req.input("nid", sql.NVarChar, `%${f.nid}%`);
    parts.push("(ISNULL(RawNid, N'') LIKE @nid OR ISNULL(CorrectedNid, N'') LIKE @nid)");
  }
  if (f.sheba) {
    req.input("sheba", sql.NVarChar, `%${f.sheba}%`);
    const download = kind === "sayah" ? " OR ISNULL(DownloadSheba, N'') LIKE @sheba" : "";
    parts.push(
      `(ISNULL(RawSheba, N'') LIKE @sheba OR ISNULL(CorrectedSheba, N'') LIKE @sheba${download})`,
    );
  }
  if (f.reason) {
    req.input("reason", sql.NVarChar, `%${f.reason}%`);
    parts.push("(ISNULL(Reason, N'') LIKE @reason OR ISNULL(Solution, N'') LIKE @reason)");
  }
  if (kind === "sayah" && f.label) {
    req.input("label", sql.NVarChar, `%${f.label}%`);
    parts.push("ISNULL(Label, N'') LIKE @label");
  }
  if (kind === "sayah" && f.stayed === "yes") parts.push("StayedMismatch = 1");
  if (kind === "sayah" && f.stayed === "no") parts.push("StayedMismatch = 0");
  if (f.resolveStatus === "open") {
    parts.push("ISNULL(ResolveStatus, N'open') <> N'resolved'");
  }
  if (f.resolveStatus === "resolved") {
    parts.push("ResolveStatus = N'resolved'");
  }
  if (f.dateFrom && /^\d{4}-\d{2}-\d{2}$/.test(f.dateFrom)) {
    req.input("dateFrom", sql.NVarChar, f.dateFrom);
    parts.push("SavedAt >= CAST(@dateFrom AS datetime)");
  }
  if (f.dateTo && /^\d{4}-\d{2}-\d{2}$/.test(f.dateTo)) {
    req.input("dateTo", sql.NVarChar, f.dateTo);
    parts.push("SavedAt < DATEADD(day, 1, CAST(@dateTo AS datetime))");
  }
  return parts.join(" AND ");
}

function mapRow(kind: ShebaReviewKind, r: Record<string, unknown>): ShebaReviewReportRow {
  const family = parseShebaReviewFamily(r.Family);
  const correctedNid = str(r.CorrectedNid);
  const correctedSheba = str(r.CorrectedSheba);
  const downloadSheba = str(r.DownloadSheba);
  return {
    id: Number(r.Id) || 0,
    kind,
    family,
    transactionId: Number(r.TransactionId) || 0,
    centerId: str(r.CenterId),
    title: str(r.CenterTitle),
    rawNid: str(r.RawNid),
    rawSheba: str(r.RawSheba),
    nid: correctedNid || str(r.RawNid),
    sheba: downloadSheba || correctedSheba || str(r.RawSheba),
    downloadSheba,
    label: str(r.Label),
    reason: str(r.Reason),
    solution: str(r.Solution),
    sayahMessage: str(r.SayahMessage),
    stayedMismatch: Number(r.StayedMismatch) === 1,
    resolveStatus: str(r.ResolveStatus) || "open",
    resolveNote: str(r.ResolveNote),
    resolvedBy: str(r.ResolvedBy),
    savedAt: isoDateTime(r.SavedAt),
    savedBy: str(r.SavedBy),
  };
}

function selectSql(kind: ShebaReviewKind): string {
  const sayah =
    kind === "sayah"
      ? "DownloadSheba, Label, SayahMessage, StayedMismatch,"
      : "CAST(NULL AS nvarchar(40)) AS DownloadSheba, CAST(NULL AS nvarchar(80)) AS Label, CAST(NULL AS nvarchar(500)) AS SayahMessage, CAST(0 AS bit) AS StayedMismatch,";
  return `
    Id, Family, TransactionId, CenterId, CenterTitle, RawNid, RawSheba,
    CorrectedNid, CorrectedSheba, ${sayah}
    Reason, Solution, ResolveStatus, ResolveNote, ResolvedBy, SavedAt, SavedBy
  `;
}

export async function browseShebaReviews(opts: {
  kind: ShebaReviewKind;
  page?: number;
  pageSize?: number;
  filters?: ShebaReviewFilters;
}) {
  const pageSize = Math.min(
    100,
    Math.max(1, opts.pageSize || SHEBA_REVIEW_PAGE_SIZE),
  );
  const page = Math.max(1, opts.page || 1);
  const offset = (page - 1) * pageSize;
  await ensureShebaReviewTables();
  const pool = await getAppPool();
  const sql = await getAppSql();
  const table = tableFor(opts.kind);
  const countReq = pool.request();
  const pageReq = pool.request();
  const where = bindFilters(countReq, sql, opts.kind, opts.filters || {});
  bindFilters(pageReq, sql, opts.kind, opts.filters || {});
  pageReq.input("offset", sql.Int, offset);
  pageReq.input("pageSize", sql.Int, pageSize);
  const [countRs, rs] = await Promise.all([
    countReq.query(`
      SELECT COUNT_BIG(1) AS Total
      FROM ${table}
      WHERE ${where}
    `),
    pageReq.query(`
      SELECT ${selectSql(opts.kind)}
      FROM ${table}
      WHERE ${where}
      ORDER BY Id DESC
      OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY
    `),
  ]);
  const total = Number(countRs.recordset[0]?.Total || 0);
  return {
    ok: true as const,
    rows: (rs.recordset as Record<string, unknown>[]).map((row) => mapRow(opts.kind, row)),
    page,
    pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / pageSize) || 1),
  };
}

async function transactionExists(family: ShebaReviewFamily, trId: number): Promise<boolean> {
  await ensureActiveTarget();
  const pool = await getReadPool();
  const sql = await getSqlTypes();
  const table = family === "yarane" ? "dbo.MakeOverTransactions" : "dbo.PayedTransaction";
  const rs = await pool
    .request()
    .input("id", sql.Int, trId)
    .query(`SELECT TOP 1 Id FROM ${table} WITH (NOLOCK) WHERE Id = @id`);
  return !!rs.recordset[0];
}

async function inferFamily(trId: number): Promise<ShebaReviewFamily | ""> {
  await ensureActiveTarget();
  const pool = await getReadPool();
  const sql = await getSqlTypes();
  const yarane = await pool
    .request()
    .input("id", sql.Int, trId)
    .query(`SELECT TOP 1 Id FROM dbo.MakeOverTransactions WITH (NOLOCK) WHERE Id = @id`);
  const mostamari = await pool
    .request()
    .input("id", sql.Int, trId)
    .query(`SELECT TOP 1 Id FROM dbo.PayedTransaction WITH (NOLOCK) WHERE Id = @id`);
  const inYarane = !!yarane.recordset[0];
  const inMostamari = !!mostamari.recordset[0];
  if (inYarane && !inMostamari) return "yarane";
  if (inMostamari && !inYarane) return "mostamari";
  return "";
}

export async function updateShebaReview(opts: {
  kind: ShebaReviewKind;
  id: number;
  transactionId?: number;
  family?: string;
  resolveStatus?: "open" | "resolved";
  resolveNote?: string;
  actor?: string;
}): Promise<ShebaReviewReportRow> {
  const id = Math.floor(Number(opts.id));
  if (!Number.isFinite(id) || id <= 0) throw new Error("شناسه ردیف نامعتبر است");
  await ensureShebaReviewTables();
  const pool = await getAppPool();
  const sql = await getAppSql();
  const table = tableFor(opts.kind);
  const idType = sql.BigInt || sql.Int;
  const current = await pool
    .request()
    .input("id", idType, id)
    .query(`
      SELECT TOP 1 Id, Family, TransactionId
      FROM ${table}
      WHERE Id = @id
    `);
  const row = current.recordset[0] as
    | { Id: number; Family: string | null; TransactionId: number }
    | undefined;
  if (!row) throw new Error("ردیف پیدا نشد");

  let family = parseShebaReviewFamily(opts.family) || parseShebaReviewFamily(row.Family);
  const nextTr =
    opts.transactionId == null ? Number(row.TransactionId) : Math.floor(Number(opts.transactionId));
  if (!Number.isFinite(nextTr) || nextTr <= 0) throw new Error("شماره تراکنش نامعتبر است");
  if (!family) family = await inferFamily(nextTr);
  if (!family) throw new Error("خانواده تراکنش مشخص نیست");
  if (!(await transactionExists(family, nextTr))) {
    throw new Error(`تراکنش #${nextTr} برای این خانواده پیدا نشد`);
  }

  if (opts.transactionId != null || !parseShebaReviewFamily(row.Family)) {
    await pool
      .request()
      .input("id", idType, id)
      .input("trId", sql.Int, nextTr)
      .input("family", sql.NVarChar, family)
      .query(`
        UPDATE ${table}
        SET TransactionId = @trId, Family = @family
        WHERE Id = @id
      `);
  }

  if (opts.resolveStatus || opts.resolveNote != null) {
    const status = opts.resolveStatus === "resolved" ? "resolved" : "open";
    const note = (opts.resolveNote || "").trim().slice(0, 400);
    const req = pool.request();
    req.input("id", idType, id);
    req.input("status", sql.NVarChar, status);
    req.input("note", sql.NVarChar, note || null);
    req.input("actor", sql.NVarChar, (opts.actor || "").slice(0, 100) || null);
    await req.query(`
      UPDATE ${table}
      SET ResolveStatus = @status,
          ResolveNote = @note,
          ResolvedBy = CASE WHEN @status = N'resolved' THEN @actor ELSE NULL END,
          ResolvedAt = CASE WHEN @status = N'resolved' THEN SYSUTCDATETIME() ELSE NULL END
      WHERE Id = @id
    `);
  }

  const saved = await pool
    .request()
    .input("id", idType, id)
    .query(`
      SELECT ${selectSql(opts.kind)}
      FROM ${table}
      WHERE Id = @id
    `);
  const next = saved.recordset[0] as Record<string, unknown> | undefined;
  if (!next) throw new Error("ذخیره ردیف ناموفق بود");
  return mapRow(opts.kind, next);
}
