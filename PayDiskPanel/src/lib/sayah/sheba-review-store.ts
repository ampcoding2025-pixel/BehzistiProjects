import { ensureAppSchema, getAppPool, getAppSql } from "@/lib/db/app-db";
import { ensureActiveTarget, getReadPool, getSqlTypes } from "@/lib/db/pool";
import { downloadSheba } from "@/lib/sayah/sheba-preprocess";
import type {
  PreprocessReportRow,
  SayahReviewRow,
} from "@/lib/sayah/yarane-sheba-review";

const PREPROCESS_TABLE = "dbo.ShebaPreprocess";
const MISMATCH_TABLE = "dbo.SayahMismatch";
const SAVE_TABLE = "dbo.ShebaReviewSave";

export type ShebaReviewFamily = "yarane" | "mostamari";

let ready: Promise<void> | null = null;

export function parseShebaReviewFamily(raw: unknown): ShebaReviewFamily | "" {
  const value = String(raw || "")
    .trim()
    .toLowerCase();
  if (value === "yarane" || value === "mostamari") return value;
  return "";
}

/** Rows saved before Family existed still belong to this transaction until backfill stamps them. */
export function familyMatchSql(alias = ""): string {
  const col = alias ? `${alias}.Family` : "Family";
  return `(${col} = @family OR ${col} IS NULL OR ${col} = N'')`;
}

async function addColumn(table: string, column: string, ddl: string): Promise<void> {
  const pool = await getAppPool();
  await pool.request().query(`
    IF COL_LENGTH(N'${table}', N'${column}') IS NULL
      ALTER TABLE ${table} ADD ${ddl};
  `);
}

async function transactionFamilies(
  ids: number[],
): Promise<Map<number, ShebaReviewFamily>> {
  const found = new Map<number, ShebaReviewFamily>();
  if (!ids.length) return found;
  await ensureActiveTarget();
  const pool = await getReadPool();
  const sql = await getSqlTypes();
  const yarane = new Set<number>();
  const mostamari = new Set<number>();
  for (const id of ids) {
    const y = await pool
      .request()
      .input("id", sql.Int, id)
      .query(`SELECT TOP 1 Id FROM dbo.MakeOverTransactions WITH (NOLOCK) WHERE Id = @id`);
    if (y.recordset[0]) yarane.add(id);
    const m = await pool
      .request()
      .input("id", sql.Int, id)
      .query(`SELECT TOP 1 Id FROM dbo.PayedTransaction WITH (NOLOCK) WHERE Id = @id`);
    if (m.recordset[0]) mostamari.add(id);
  }
  for (const id of ids) {
    const inYarane = yarane.has(id);
    const inMostamari = mostamari.has(id);
    if (inYarane && !inMostamari) found.set(id, "yarane");
    else if (inMostamari && !inYarane) found.set(id, "mostamari");
  }
  return found;
}

async function backfillFamily(table: string): Promise<void> {
  const pool = await getAppPool();
  const sql = await getAppSql();
  const rs = await pool.request().query(`
    SELECT DISTINCT TransactionId
    FROM ${table}
    WHERE Family IS NULL OR Family = N''
  `);
  const ids = (rs.recordset as Array<{ TransactionId?: unknown }>)
    .map((row) => Number(row.TransactionId))
    .filter((id) => Number.isFinite(id) && id > 0);
  if (!ids.length) return;
  let families: Map<number, ShebaReviewFamily>;
  try {
    families = await transactionFamilies(ids);
  } catch {
    return;
  }
  for (const [trId, family] of families) {
    const req = pool.request();
    req.input("trId", sql.Int, trId);
    req.input("family", sql.NVarChar, family);
    await req.query(`
      UPDATE ${table}
      SET Family = @family
      WHERE TransactionId = @trId
        AND (Family IS NULL OR Family = N'')
    `);
  }
}

export async function ensureShebaReviewTables(): Promise<void> {
  if (!ready) {
    ready = (async () => {
      await ensureAppSchema();
      const pool = await getAppPool();
      await pool.request().query(`
        IF OBJECT_ID(N'${PREPROCESS_TABLE}', N'U') IS NULL
        BEGIN
          CREATE TABLE ${PREPROCESS_TABLE} (
            Id bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_ShebaPreprocess PRIMARY KEY,
            TransactionId int NOT NULL,
            Family nvarchar(20) NULL,
            CenterId nvarchar(30) NOT NULL,
            CenterTitle nvarchar(200) NULL,
            RawNid nvarchar(40) NULL,
            RawSheba nvarchar(60) NULL,
            CorrectedNid nvarchar(40) NULL,
            CorrectedSheba nvarchar(40) NULL,
            Reason nvarchar(500) NOT NULL,
            Solution nvarchar(500) NULL,
            ResolveStatus nvarchar(20) NOT NULL CONSTRAINT DF_ShebaPreprocess_Resolve DEFAULT (N'open'),
            ResolveNote nvarchar(400) NULL,
            ResolvedBy nvarchar(100) NULL,
            ResolvedAt datetime2 NULL,
            SavedAt datetime2 NOT NULL CONSTRAINT DF_ShebaPreprocess_At DEFAULT (SYSUTCDATETIME()),
            SavedBy nvarchar(100) NULL
          );
          CREATE INDEX IX_ShebaPreprocess_Tr ON ${PREPROCESS_TABLE} (TransactionId, CenterId);
        END
        IF OBJECT_ID(N'${MISMATCH_TABLE}', N'U') IS NULL
        BEGIN
          CREATE TABLE ${MISMATCH_TABLE} (
            Id bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_SayahMismatch PRIMARY KEY,
            TransactionId int NOT NULL,
            Family nvarchar(20) NULL,
            CenterId nvarchar(30) NOT NULL,
            CenterTitle nvarchar(200) NULL,
            RawNid nvarchar(40) NULL,
            RawSheba nvarchar(60) NULL,
            CorrectedNid nvarchar(40) NULL,
            CorrectedSheba nvarchar(40) NULL,
            DownloadSheba nvarchar(40) NULL,
            Label nvarchar(80) NOT NULL,
            Reason nvarchar(500) NOT NULL,
            Solution nvarchar(500) NULL,
            SayahMessage nvarchar(500) NULL,
            RawMatched bit NULL,
            CorrectedMatched bit NULL,
            StayedMismatch bit NOT NULL CONSTRAINT DF_SayahMismatch_Stay DEFAULT (0),
            ResolveStatus nvarchar(20) NOT NULL CONSTRAINT DF_SayahMismatch_Resolve DEFAULT (N'open'),
            ResolveNote nvarchar(400) NULL,
            ResolvedBy nvarchar(100) NULL,
            ResolvedAt datetime2 NULL,
            SavedAt datetime2 NOT NULL CONSTRAINT DF_SayahMismatch_At DEFAULT (SYSUTCDATETIME()),
            SavedBy nvarchar(100) NULL
          );
          CREATE INDEX IX_SayahMismatch_Tr ON ${MISMATCH_TABLE} (TransactionId, CenterId);
        END
        IF COL_LENGTH(N'${PREPROCESS_TABLE}', N'Solution') IS NULL
          ALTER TABLE ${PREPROCESS_TABLE} ADD Solution nvarchar(500) NULL;
        IF COL_LENGTH(N'${MISMATCH_TABLE}', N'Solution') IS NULL
          ALTER TABLE ${MISMATCH_TABLE} ADD Solution nvarchar(500) NULL;
        IF OBJECT_ID(N'${SAVE_TABLE}', N'U') IS NULL
        BEGIN
          CREATE TABLE ${SAVE_TABLE} (
            TransactionId int NOT NULL,
            Family nvarchar(20) NOT NULL,
            Kind nvarchar(20) NOT NULL,
            SavedRowCount int NOT NULL,
            StayedCount int NOT NULL CONSTRAINT DF_ShebaReviewSave_Stay DEFAULT (0),
            SavedAt datetime2 NOT NULL CONSTRAINT DF_ShebaReviewSave_At DEFAULT (SYSUTCDATETIME()),
            SavedBy nvarchar(100) NULL,
            CONSTRAINT PK_ShebaReviewSave PRIMARY KEY (TransactionId, Family, Kind)
          );
        END
      `);
      await addColumn(PREPROCESS_TABLE, "Family", "Family nvarchar(20) NULL");
      await addColumn(MISMATCH_TABLE, "Family", "Family nvarchar(20) NULL");
      await addColumn(
        PREPROCESS_TABLE,
        "ResolveStatus",
        "ResolveStatus nvarchar(20) NOT NULL CONSTRAINT DF_ShebaPreprocess_Resolve DEFAULT (N'open')",
      );
      await addColumn(PREPROCESS_TABLE, "ResolveNote", "ResolveNote nvarchar(400) NULL");
      await addColumn(PREPROCESS_TABLE, "ResolvedBy", "ResolvedBy nvarchar(100) NULL");
      await addColumn(PREPROCESS_TABLE, "ResolvedAt", "ResolvedAt datetime2 NULL");
      await addColumn(
        MISMATCH_TABLE,
        "ResolveStatus",
        "ResolveStatus nvarchar(20) NOT NULL CONSTRAINT DF_SayahMismatch_Resolve DEFAULT (N'open')",
      );
      await addColumn(MISMATCH_TABLE, "ResolveNote", "ResolveNote nvarchar(400) NULL");
      await addColumn(MISMATCH_TABLE, "ResolvedBy", "ResolvedBy nvarchar(100) NULL");
      await addColumn(MISMATCH_TABLE, "ResolvedAt", "ResolvedAt datetime2 NULL");
      await addColumn(MISMATCH_TABLE, "SayahFailed", "SayahFailed bit NOT NULL CONSTRAINT DF_SayahMismatch_Failed DEFAULT (0)");
      await pool.request().query(`
        IF NOT EXISTS (
          SELECT 1 FROM sys.indexes
          WHERE name = N'IX_ShebaPreprocess_FamilyTr' AND object_id = OBJECT_ID(N'${PREPROCESS_TABLE}')
        )
          CREATE INDEX IX_ShebaPreprocess_FamilyTr ON ${PREPROCESS_TABLE} (Family, TransactionId, CenterId);
        IF NOT EXISTS (
          SELECT 1 FROM sys.indexes
          WHERE name = N'IX_SayahMismatch_FamilyTr' AND object_id = OBJECT_ID(N'${MISMATCH_TABLE}')
        )
          CREATE INDEX IX_SayahMismatch_FamilyTr ON ${MISMATCH_TABLE} (Family, TransactionId, CenterId);
      `);
      await backfillFamily(PREPROCESS_TABLE);
      await backfillFamily(MISMATCH_TABLE);
    })().catch((err) => {
      ready = null;
      throw err;
    });
  }
  await ready;
}

export async function savePreprocessRows(opts: {
  trId: number;
  family: ShebaReviewFamily;
  savedBy: string;
  rows: PreprocessReportRow[];
}): Promise<number> {
  await ensureShebaReviewTables();
  const pool = await getAppPool();
  const sql = await getAppSql();
  const del = pool.request();
  del.input("trId", sql.Int, opts.trId);
  del.input("family", sql.NVarChar, opts.family);
  await del.query(`
    DELETE FROM ${PREPROCESS_TABLE}
    WHERE TransactionId = @trId AND ${familyMatchSql()}
  `);
  for (const row of opts.rows) {
    const req = pool.request();
    req.input("trId", sql.Int, opts.trId);
    req.input("family", sql.NVarChar, opts.family);
    req.input("centerId", sql.NVarChar, row.centerId.slice(0, 30));
    req.input("title", sql.NVarChar, row.title.slice(0, 200));
    req.input("rawNid", sql.NVarChar, row.rawNid.slice(0, 40));
    req.input("rawSheba", sql.NVarChar, row.rawSheba.slice(0, 60));
    req.input("nid", sql.NVarChar, row.correctedNid.slice(0, 40));
    req.input("sheba", sql.NVarChar, row.correctedSheba.slice(0, 40));
    req.input("reason", sql.NVarChar, row.reason.slice(0, 500));
    req.input("solution", sql.NVarChar, String(row.solution || "").slice(0, 500));
    req.input("savedBy", sql.NVarChar, opts.savedBy.slice(0, 100));
    await req.query(`
      INSERT INTO ${PREPROCESS_TABLE}
        (TransactionId, Family, CenterId, CenterTitle, RawNid, RawSheba, CorrectedNid, CorrectedSheba, Reason, Solution, SavedBy)
      VALUES
        (@trId, @family, @centerId, @title, @rawNid, @rawSheba, @nid, @sheba, @reason, @solution, @savedBy)
    `);
  }
  await recordReviewSave({
    trId: opts.trId,
    family: opts.family,
    kind: "preprocess",
    rowCount: opts.rows.length,
    stayedCount: 0,
    savedBy: opts.savedBy,
  });
  return opts.rows.length;
}

export async function clearSayahMismatchRows(
  trId: number,
  family: ShebaReviewFamily,
): Promise<void> {
  await ensureShebaReviewTables();
  const pool = await getAppPool();
  const sql = await getAppSql();
  const del = pool.request();
  del.input("trId", sql.Int, trId);
  del.input("family", sql.NVarChar, family);
  await del.query(`
    DELETE FROM ${MISMATCH_TABLE}
    WHERE TransactionId = @trId AND ${familyMatchSql()}
  `);
}

export async function appendSayahMismatchRows(opts: {
  trId: number;
  family: ShebaReviewFamily;
  savedBy: string;
  rows: SayahReviewRow[];
}): Promise<number> {
  await ensureShebaReviewTables();
  const pool = await getAppPool();
  const sql = await getAppSql();
  const mismatches = opts.rows.filter(
    (row) => row.stayedMismatch || row.resolvedByPreprocess || row.downloadSheba,
  );
  for (const row of mismatches) {
    await insertSayahFinding(opts.trId, opts.family, opts.savedBy, row, true);
  }
  return mismatches.length;
}

function sayahCallFailed(row: SayahReviewRow): boolean {
  return (
    row.stayedMismatch &&
    !row.missingOrBroken &&
    row.correctedMatched == null &&
    row.rawMatched == null
  );
}

async function insertSayahFinding(
  trId: number,
  family: ShebaReviewFamily,
  savedBy: string,
  row: SayahReviewRow,
  replaceSameTitle: boolean,
) {
  const pool = await getAppPool();
  const sql = await getAppSql();
  const req = pool.request();
  req.input("trId", sql.Int, trId);
  req.input("family", sql.NVarChar, family);
  req.input("centerId", sql.NVarChar, row.centerId.slice(0, 30));
  req.input("title", sql.NVarChar, row.title.slice(0, 200));
  req.input("rawNid", sql.NVarChar, row.rawNid.slice(0, 40));
  req.input("rawSheba", sql.NVarChar, row.rawSheba.slice(0, 60));
  req.input("nid", sql.NVarChar, row.correctedNid.slice(0, 40));
  req.input("sheba", sql.NVarChar, row.correctedSheba.slice(0, 40));
  req.input("download", sql.NVarChar, row.downloadSheba.slice(0, 40));
  req.input("label", sql.NVarChar, row.label.slice(0, 80));
  req.input("reason", sql.NVarChar, row.reason.slice(0, 500));
  req.input("solution", sql.NVarChar, String(row.solution || row.sayahMessage || "").slice(0, 500));
  req.input("sayah", sql.NVarChar, row.sayahMessage.slice(0, 500));
  req.input("rawMatched", sql.Int, row.rawMatched == null ? null : row.rawMatched ? 1 : 0);
  req.input(
    "correctedMatched",
    sql.Int,
    row.correctedMatched == null ? null : row.correctedMatched ? 1 : 0,
  );
  req.input("stayed", sql.Int, row.stayedMismatch ? 1 : 0);
  req.input("failed", sql.Int, sayahCallFailed(row) ? 1 : 0);
  req.input("savedBy", sql.NVarChar, savedBy.slice(0, 100));
  const titlePred = replaceSameTitle ? "AND CenterTitle = @title" : "";
  await req.query(`
    DELETE FROM ${MISMATCH_TABLE}
    WHERE TransactionId = @trId AND Family = @family AND CenterId = @centerId ${titlePred};
    INSERT INTO ${MISMATCH_TABLE}
      (TransactionId, Family, CenterId, CenterTitle, RawNid, RawSheba, CorrectedNid, CorrectedSheba,
       DownloadSheba, Label, Reason, Solution, SayahMessage, RawMatched, CorrectedMatched, StayedMismatch, SayahFailed, SavedBy)
    VALUES
      (@trId, @family, @centerId, @title, @rawNid, @rawSheba, @nid, @sheba,
       @download, @label, @reason, @solution, @sayah, @rawMatched, @correctedMatched, @stayed, @failed, @savedBy)
  `);
}

export async function saveSayahMismatchRows(opts: {
  trId: number;
  family: ShebaReviewFamily;
  savedBy: string;
  rows: SayahReviewRow[];
}): Promise<number> {
  await ensureShebaReviewTables();
  const pool = await getAppPool();
  const sql = await getAppSql();
  const del = pool.request();
  del.input("trId", sql.Int, opts.trId);
  del.input("family", sql.NVarChar, opts.family);
  await del.query(`
    DELETE FROM ${MISMATCH_TABLE}
    WHERE TransactionId = @trId AND ${familyMatchSql()}
  `);
  // Keep every Sayah finding: resolved rows carry the sheba/NID the diskette must use.
  const mismatches = opts.rows.filter(
    (row) => row.stayedMismatch || row.resolvedByPreprocess || row.downloadSheba,
  );
  for (const row of mismatches) {
    await insertSayahFinding(opts.trId, opts.family, opts.savedBy, row, false);
  }
  await recordReviewSave({
    trId: opts.trId,
    family: opts.family,
    kind: "sayah",
    rowCount: mismatches.length,
    stayedCount: mismatches.filter((row) => row.stayedMismatch).length,
    savedBy: opts.savedBy,
  });
  return mismatches.length;
}

async function recordReviewSave(opts: {
  trId: number;
  family: ShebaReviewFamily;
  kind: "preprocess" | "sayah";
  rowCount: number;
  stayedCount: number;
  savedBy: string;
}): Promise<void> {
  const pool = await getAppPool();
  const sql = await getAppSql();
  const req = pool.request();
  req.input("trId", sql.Int, opts.trId);
  req.input("family", sql.NVarChar, opts.family);
  req.input("kind", sql.NVarChar, opts.kind);
  req.input("rowCount", sql.Int, opts.rowCount);
  req.input("stayedCount", sql.Int, opts.stayedCount);
  req.input("savedBy", sql.NVarChar, opts.savedBy.slice(0, 100));
  await req.query(`
    MERGE ${SAVE_TABLE} AS t
    USING (SELECT @trId AS TransactionId, @family AS Family, @kind AS Kind) AS s
      ON t.TransactionId = s.TransactionId AND t.Family = s.Family AND t.Kind = s.Kind
    WHEN MATCHED THEN
      UPDATE SET SavedRowCount = @rowCount, StayedCount = @stayedCount, SavedAt = SYSUTCDATETIME(), SavedBy = @savedBy
    WHEN NOT MATCHED THEN
      INSERT (TransactionId, Family, Kind, SavedRowCount, StayedCount, SavedBy)
      VALUES (@trId, @family, @kind, @rowCount, @stayedCount, @savedBy);
  `);
}

export async function countSayahFindings(
  trId: number,
  family: ShebaReviewFamily,
): Promise<{ findingCount: number; stayedCount: number; failedCount: number; resolvedCount: number }> {
  await ensureShebaReviewTables();
  const pool = await getAppPool();
  const sql = await getAppSql();
  const req = pool.request();
  req.input("trId", sql.Int, trId);
  req.input("family", sql.NVarChar, family);
  const rs = await req.query(`
    SELECT
      COUNT(*) AS findingCount,
      SUM(CASE WHEN StayedMismatch = 1 THEN 1 ELSE 0 END) AS stayedCount,
      SUM(CASE WHEN SayahFailed = 1 THEN 1 ELSE 0 END) AS failedCount,
      SUM(CASE WHEN StayedMismatch = 0 THEN 1 ELSE 0 END) AS resolvedCount
    FROM ${MISMATCH_TABLE}
    WHERE TransactionId = @trId AND ${familyMatchSql()}
  `);
  const row = rs.recordset[0] as Record<string, unknown> | undefined;
  return {
    findingCount: Number(row?.findingCount || 0),
    stayedCount: Number(row?.stayedCount || 0),
    failedCount: Number(row?.failedCount || 0),
    resolvedCount: Number(row?.resolvedCount || 0),
  };
}

function mapSavedSayahRow(
  row: Record<string, unknown>,
  preprocessIds: Set<string>,
): SayahReviewRow {
  const label = String(row.Label || "").trim();
  const stayedMismatch = Number(row.StayedMismatch) === 1;
  const centerId = String(row.CenterId || "").trim();
  return {
    centerId,
    title: String(row.CenterTitle || "").trim(),
    rawNid: String(row.RawNid || "").trim(),
    rawSheba: String(row.RawSheba || "").trim(),
    correctedNid: String(row.CorrectedNid || "").trim(),
    correctedSheba: String(row.CorrectedSheba || "").trim(),
    downloadSheba: String(row.DownloadSheba || "").trim(),
    rawMatched: bitOrNull(row.RawMatched),
    correctedMatched: bitOrNull(row.CorrectedMatched),
    resolvedByPreprocess: label.includes("پیش‌پردازش"),
    stayedMismatch,
    missingOrBroken: label === "ورود داده" || preprocessIds.has(centerId),
    fromPreprocess: preprocessIds.has(centerId) || label === "ورود داده",
    label,
    reason: String(row.Reason || "").trim(),
    solution: String(row.Solution || "").trim(),
    sayahMessage: String(row.SayahMessage || "").trim(),
  };
}

export async function listSayahFindingsPage(opts: {
  trId: number;
  family: ShebaReviewFamily;
  stayed: boolean;
  page: number;
  pageSize: number;
}): Promise<{ rows: SayahReviewRow[]; total: number }> {
  await ensureShebaReviewTables();
  const pool = await getAppPool();
  const sql = await getAppSql();
  const page = Math.max(1, Math.floor(opts.page) || 1);
  const pageSize = Math.min(50, Math.max(1, Math.floor(opts.pageSize) || 10));
  const offset = (page - 1) * pageSize;
  const countReq = pool.request();
  countReq.input("trId", sql.Int, opts.trId);
  countReq.input("family", sql.NVarChar, opts.family);
  countReq.input("stayed", sql.Int, opts.stayed ? 1 : 0);
  const countRs = await countReq.query(`
    SELECT COUNT(*) AS n
    FROM ${MISMATCH_TABLE}
    WHERE TransactionId = @trId AND ${familyMatchSql()} AND StayedMismatch = @stayed
  `);
  const total = Number(countRs.recordset[0]?.n || 0);
  const preReq = pool.request();
  preReq.input("trId", sql.Int, opts.trId);
  preReq.input("family", sql.NVarChar, opts.family);
  const pre = await preReq.query(`
    SELECT CenterId FROM ${PREPROCESS_TABLE}
    WHERE TransactionId = @trId AND ${familyMatchSql()}
  `);
  const preprocessIds = new Set(
    (pre.recordset as Array<Record<string, unknown>>).map((row) => String(row.CenterId || "").trim()),
  );
  const req = pool.request();
  req.input("trId", sql.Int, opts.trId);
  req.input("family", sql.NVarChar, opts.family);
  req.input("stayed", sql.Int, opts.stayed ? 1 : 0);
  req.input("offset", sql.Int, offset);
  req.input("pageSize", sql.Int, pageSize);
  const rs = await req.query(`
    SELECT CenterId, CenterTitle, RawNid, RawSheba, CorrectedNid, CorrectedSheba, DownloadSheba,
           Label, Reason, Solution, SayahMessage, RawMatched, CorrectedMatched, StayedMismatch
    FROM ${MISMATCH_TABLE}
    WHERE TransactionId = @trId AND ${familyMatchSql()} AND StayedMismatch = @stayed
    ORDER BY Id
    OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY
  `);
  return {
    total,
    rows: (rs.recordset as Array<Record<string, unknown>>).map((row) =>
      mapSavedSayahRow(row, preprocessIds),
    ),
  };
}

export async function clearSayahFindingsForCenters(
  trId: number,
  family: ShebaReviewFamily,
  centerIds: string[],
): Promise<void> {
  const ids = centerIds.map((id) => String(id).trim()).filter(Boolean).slice(0, 40);
  if (!ids.length) return;
  await ensureShebaReviewTables();
  const pool = await getAppPool();
  const sql = await getAppSql();
  const req = pool.request();
  req.input("trId", sql.Int, trId);
  req.input("family", sql.NVarChar, family);
  const list = ids.map((id) => `N'${id.replace(/'/g, "")}'`).join(",");
  await req.query(`
    DELETE FROM ${MISMATCH_TABLE}
    WHERE TransactionId = @trId AND Family = @family AND CenterId IN (${list})
  `);
}

export async function listFailedSayahCenterIds(
  trId: number,
  family: ShebaReviewFamily,
  limit = 40,
): Promise<string[]> {
  await ensureShebaReviewTables();
  const pool = await getAppPool();
  const sql = await getAppSql();
  const req = pool.request();
  req.input("trId", sql.Int, trId);
  req.input("family", sql.NVarChar, family);
  req.input("limit", sql.Int, Math.min(40, Math.max(1, limit)));
  const rs = await req.query(`
    SELECT DISTINCT TOP (@limit) CenterId
    FROM ${MISMATCH_TABLE}
    WHERE TransactionId = @trId AND ${familyMatchSql()} AND SayahFailed = 1
    ORDER BY CenterId
  `);
  return (rs.recordset as Array<Record<string, unknown>>)
    .map((row) => String(row.CenterId || "").trim())
    .filter(Boolean);
}

export async function markSayahSavedFromStore(opts: {
  trId: number;
  family: ShebaReviewFamily;
  savedBy: string;
}): Promise<{ saved: number; stayedCount: number }> {
  const counts = await countSayahFindings(opts.trId, opts.family);
  await recordReviewSave({
    trId: opts.trId,
    family: opts.family,
    kind: "sayah",
    rowCount: counts.findingCount,
    stayedCount: counts.stayedCount,
    savedBy: opts.savedBy,
  });
  return { saved: counts.findingCount, stayedCount: counts.stayedCount };
}

function bitOrNull(v: unknown): boolean | null {
  if (v == null || v === "") return null;
  return Number(v) === 1 || v === true;
}

export type SavedShebaReview = {
  preprocessSaved: boolean;
  sayahSaved: boolean;
  stayedCount: number;
  preprocessRows: PreprocessReportRow[];
  sayahRows: SayahReviewRow[];
};

/** Saved preprocess and Sayah rows for one transaction, including a zero-row save. */
export async function loadSavedShebaReview(
  trId: number,
  family: ShebaReviewFamily,
): Promise<SavedShebaReview> {
  await ensureShebaReviewTables();
  const pool = await getAppPool();
  const sql = await getAppSql();
  const markReq = pool.request();
  markReq.input("trId", sql.Int, trId);
  markReq.input("family", sql.NVarChar, family);
  const marks = await markReq.query(`
    SELECT Kind, StayedCount
    FROM ${SAVE_TABLE}
    WHERE TransactionId = @trId AND Family = @family
  `);
  const markKinds = new Set(
    (marks.recordset as Array<Record<string, unknown>>).map((row) => String(row.Kind || "")),
  );

  const preReq = pool.request();
  preReq.input("trId", sql.Int, trId);
  preReq.input("family", sql.NVarChar, family);
  const pre = await preReq.query(`
    SELECT CenterId, CenterTitle, RawNid, RawSheba, CorrectedNid, CorrectedSheba, Reason, Solution
    FROM ${PREPROCESS_TABLE}
    WHERE TransactionId = @trId AND ${familyMatchSql()}
    ORDER BY Id
  `);
  const preprocessRows = (pre.recordset as Array<Record<string, unknown>>).map((row) => ({
    centerId: String(row.CenterId || "").trim(),
    title: String(row.CenterTitle || "").trim(),
    rawNid: String(row.RawNid || "").trim(),
    rawSheba: String(row.RawSheba || "").trim(),
    correctedNid: String(row.CorrectedNid || "").trim(),
    correctedSheba: String(row.CorrectedSheba || "").trim(),
    reason: String(row.Reason || "").trim(),
    solution: String(row.Solution || "").trim(),
    missingNid: false,
    missingSheba: false,
    changed: true,
  }));

  const sayahReq = pool.request();
  sayahReq.input("trId", sql.Int, trId);
  sayahReq.input("family", sql.NVarChar, family);
  const sayah = await sayahReq.query(`
    SELECT CenterId, CenterTitle, RawNid, RawSheba, CorrectedNid, CorrectedSheba, DownloadSheba,
           Label, Reason, Solution, SayahMessage, RawMatched, CorrectedMatched, StayedMismatch
    FROM ${MISMATCH_TABLE}
    WHERE TransactionId = @trId AND ${familyMatchSql()}
    ORDER BY Id
  `);
  const preprocessIds = new Set(preprocessRows.map((row) => row.centerId));
  const sayahRows = (sayah.recordset as Array<Record<string, unknown>>).map((row) => {
    const label = String(row.Label || "").trim();
    const stayedMismatch = Number(row.StayedMismatch) === 1;
    const centerId = String(row.CenterId || "").trim();
    return {
      centerId,
      title: String(row.CenterTitle || "").trim(),
      rawNid: String(row.RawNid || "").trim(),
      rawSheba: String(row.RawSheba || "").trim(),
      correctedNid: String(row.CorrectedNid || "").trim(),
      correctedSheba: String(row.CorrectedSheba || "").trim(),
      downloadSheba: String(row.DownloadSheba || "").trim(),
      rawMatched: bitOrNull(row.RawMatched),
      correctedMatched: bitOrNull(row.CorrectedMatched),
      resolvedByPreprocess: label.includes("پیش‌پردازش"),
      stayedMismatch,
      missingOrBroken: label === "ورود داده" || preprocessIds.has(centerId),
      fromPreprocess: preprocessIds.has(centerId) || label === "ورود داده",
      label,
      reason: String(row.Reason || "").trim(),
      solution: String(row.Solution || "").trim(),
      sayahMessage: String(row.SayahMessage || "").trim(),
    };
  });

  return {
    preprocessSaved: markKinds.has("preprocess") || preprocessRows.length > 0,
    sayahSaved: markKinds.has("sayah") || sayahRows.length > 0,
    stayedCount: sayahRows.filter((row) => row.stayedMismatch).length,
    preprocessRows,
    sayahRows,
  };
}

function usableSavedSheba(raw: unknown): string {
  const sheba = downloadSheba(raw);
  return /^IR\d{24}$/.test(sheba) ? sheba : "";
}

export type ShebaDownloadFix = {
  nid: string;
  sheba: string;
};

/** Step label for a center that was saved in preprocess and/or Sayah. */
export async function loadShebaReviewMarks(
  trId: number,
  family: ShebaReviewFamily,
): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  try {
    await ensureShebaReviewTables();
    const pool = await getAppPool();
    const sql = await getAppSql();
    const preReq = pool.request();
    preReq.input("trId", sql.Int, trId);
    preReq.input("family", sql.NVarChar, family);
    const pre = await preReq.query(`
      SELECT CenterId
      FROM ${PREPROCESS_TABLE}
      WHERE TransactionId = @trId AND ${familyMatchSql()}
    `);
    const preprocess = new Set(
      (pre.recordset as Array<Record<string, unknown>>).map((row) =>
        String(row.CenterId ?? "").trim(),
      ),
    );
    const sayahReq = pool.request();
    sayahReq.input("trId", sql.Int, trId);
    sayahReq.input("family", sql.NVarChar, family);
    const sayah = await sayahReq.query(`
      SELECT CenterId, Label, StayedMismatch
      FROM ${MISMATCH_TABLE}
      WHERE TransactionId = @trId AND ${familyMatchSql()}
    `);
    const sayahByCenter = new Map<string, { label: string; stayed: boolean }>();
    for (const row of sayah.recordset as Array<Record<string, unknown>>) {
      const id = String(row.CenterId ?? "").trim();
      if (!id) continue;
      sayahByCenter.set(id, {
        label: String(row.Label || "").trim(),
        stayed: Number(row.StayedMismatch) === 1,
      });
    }
    for (const id of new Set([...preprocess, ...sayahByCenter.keys()])) {
      if (!id) continue;
      const parts: string[] = [];
      if (preprocess.has(id)) parts.push("پیش‌پردازش");
      const sayahMark = sayahByCenter.get(id);
      if (sayahMark) {
        const sayahLabel = sayahMark.label && sayahMark.label !== "سیاح"
          ? `سیاح · ${sayahMark.label}`
          : "سیاح";
        parts.push(sayahLabel);
        if (sayahMark.stayed) parts.push("مغایرت مانده");
      }
      map.set(id, parts.join(" · "));
    }
  } catch {
    return map;
  }
  return map;
}

/** Saved corrections for diskette download. Empty map if the review was never saved. */
export async function loadShebaDownloadFixes(
  trId: number,
  family: ShebaReviewFamily,
): Promise<Map<string, ShebaDownloadFix>> {
  const map = new Map<string, ShebaDownloadFix>();
  try {
    await ensureShebaReviewTables();
    const pool = await getAppPool();
    const sql = await getAppSql();
    const req = pool.request();
    req.input("trId", sql.Int, trId);
    req.input("family", sql.NVarChar, family);
    const pre = await req.query(`
      SELECT CenterId, CorrectedNid, CorrectedSheba
      FROM ${PREPROCESS_TABLE}
      WHERE TransactionId = @trId AND ${familyMatchSql()}
    `);
    for (const row of pre.recordset as Array<Record<string, unknown>>) {
      map.set(String(row.CenterId), {
        nid: String(row.CorrectedNid || "").trim(),
        sheba: usableSavedSheba(row.CorrectedSheba),
      });
    }
    const req2 = pool.request();
    req2.input("trId", sql.Int, trId);
    req2.input("family", sql.NVarChar, family);
    const sayah = await req2.query(`
      SELECT CenterId, CorrectedNid, DownloadSheba, StayedMismatch
      FROM ${MISMATCH_TABLE}
      WHERE TransactionId = @trId AND ${familyMatchSql()}
    `);
    for (const row of sayah.recordset as Array<Record<string, unknown>>) {
      const id = String(row.CenterId);
      const prev = map.get(id);
      const stayed = Number(row.StayedMismatch) === 1;
      // A stayed mismatch has no proven replacement sheba. Keep the preprocess sheba.
      const sheba = stayed ? "" : usableSavedSheba(row.DownloadSheba);
      map.set(id, {
        nid: String(row.CorrectedNid || prev?.nid || "").trim(),
        sheba: sheba || prev?.sheba || "",
      });
    }
  } catch {
    return map;
  }
  return map;
}
