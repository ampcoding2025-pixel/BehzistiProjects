import { ensureAppSchema, getAppPool, getAppSql } from "@/lib/db/app-db";
import { downloadSheba } from "@/lib/sayah/sheba-preprocess";
import type {
  PreprocessReportRow,
  SayahReviewRow,
} from "@/lib/sayah/yarane-sheba-review";

const PREPROCESS_TABLE = "dbo.ShebaPreprocess";
const MISMATCH_TABLE = "dbo.SayahMismatch";

let ready: Promise<void> | null = null;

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
            CenterId nvarchar(30) NOT NULL,
            CenterTitle nvarchar(200) NULL,
            RawNid nvarchar(40) NULL,
            RawSheba nvarchar(60) NULL,
            CorrectedNid nvarchar(40) NULL,
            CorrectedSheba nvarchar(40) NULL,
            Reason nvarchar(500) NOT NULL,
            Solution nvarchar(500) NULL,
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
            SavedAt datetime2 NOT NULL CONSTRAINT DF_SayahMismatch_At DEFAULT (SYSUTCDATETIME()),
            SavedBy nvarchar(100) NULL
          );
          CREATE INDEX IX_SayahMismatch_Tr ON ${MISMATCH_TABLE} (TransactionId, CenterId);
        END
        IF COL_LENGTH(N'${PREPROCESS_TABLE}', N'Solution') IS NULL
          ALTER TABLE ${PREPROCESS_TABLE} ADD Solution nvarchar(500) NULL;
        IF COL_LENGTH(N'${MISMATCH_TABLE}', N'Solution') IS NULL
          ALTER TABLE ${MISMATCH_TABLE} ADD Solution nvarchar(500) NULL;
      `);
    })().catch((err) => {
      ready = null;
      throw err;
    });
  }
  await ready;
}

export async function savePreprocessRows(opts: {
  trId: number;
  savedBy: string;
  rows: PreprocessReportRow[];
}): Promise<number> {
  await ensureShebaReviewTables();
  const pool = await getAppPool();
  const sql = await getAppSql();
  const del = pool.request();
  del.input("trId", sql.Int, opts.trId);
  await del.query(`DELETE FROM ${PREPROCESS_TABLE} WHERE TransactionId = @trId`);
  for (const row of opts.rows) {
    const req = pool.request();
    req.input("trId", sql.Int, opts.trId);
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
        (TransactionId, CenterId, CenterTitle, RawNid, RawSheba, CorrectedNid, CorrectedSheba, Reason, Solution, SavedBy)
      VALUES
        (@trId, @centerId, @title, @rawNid, @rawSheba, @nid, @sheba, @reason, @solution, @savedBy)
    `);
  }
  return opts.rows.length;
}

export async function saveSayahMismatchRows(opts: {
  trId: number;
  savedBy: string;
  rows: SayahReviewRow[];
}): Promise<number> {
  await ensureShebaReviewTables();
  const pool = await getAppPool();
  const sql = await getAppSql();
  const del = pool.request();
  del.input("trId", sql.Int, opts.trId);
  await del.query(`DELETE FROM ${MISMATCH_TABLE} WHERE TransactionId = @trId`);
  // Keep every Sayah finding: resolved rows carry the sheba/NID the diskette must use.
  const mismatches = opts.rows.filter(
    (row) => row.stayedMismatch || row.resolvedByPreprocess || row.downloadSheba,
  );
  for (const row of mismatches) {
    const req = pool.request();
    req.input("trId", sql.Int, opts.trId);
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
    req.input("savedBy", sql.NVarChar, opts.savedBy.slice(0, 100));
    await req.query(`
      INSERT INTO ${MISMATCH_TABLE}
        (TransactionId, CenterId, CenterTitle, RawNid, RawSheba, CorrectedNid, CorrectedSheba,
         DownloadSheba, Label, Reason, Solution, SayahMessage, RawMatched, CorrectedMatched, StayedMismatch, SavedBy)
      VALUES
        (@trId, @centerId, @title, @rawNid, @rawSheba, @nid, @sheba,
         @download, @label, @reason, @solution, @sayah, @rawMatched, @correctedMatched, @stayed, @savedBy)
    `);
  }
  return mismatches.length;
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
): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  try {
    await ensureShebaReviewTables();
    const pool = await getAppPool();
    const sql = await getAppSql();
    const preReq = pool.request();
    preReq.input("trId", sql.Int, trId);
    const pre = await preReq.query(`
      SELECT CenterId
      FROM ${PREPROCESS_TABLE}
      WHERE TransactionId = @trId
    `);
    const preprocess = new Set(
      (pre.recordset as Array<Record<string, unknown>>).map((row) =>
        String(row.CenterId ?? "").trim(),
      ),
    );
    const sayahReq = pool.request();
    sayahReq.input("trId", sql.Int, trId);
    const sayah = await sayahReq.query(`
      SELECT CenterId, Label, StayedMismatch
      FROM ${MISMATCH_TABLE}
      WHERE TransactionId = @trId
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
): Promise<Map<string, ShebaDownloadFix>> {
  const map = new Map<string, ShebaDownloadFix>();
  try {
    await ensureShebaReviewTables();
    const pool = await getAppPool();
    const sql = await getAppSql();
    const req = pool.request();
    req.input("trId", sql.Int, trId);
    const pre = await req.query(`
      SELECT CenterId, CorrectedNid, CorrectedSheba
      FROM ${PREPROCESS_TABLE}
      WHERE TransactionId = @trId
    `);
    for (const row of pre.recordset as Array<Record<string, unknown>>) {
      map.set(String(row.CenterId), {
        nid: String(row.CorrectedNid || "").trim(),
        sheba: usableSavedSheba(row.CorrectedSheba),
      });
    }
    const req2 = pool.request();
    req2.input("trId", sql.Int, trId);
    const sayah = await req2.query(`
      SELECT CenterId, CorrectedNid, DownloadSheba, StayedMismatch
      FROM ${MISMATCH_TABLE}
      WHERE TransactionId = @trId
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
