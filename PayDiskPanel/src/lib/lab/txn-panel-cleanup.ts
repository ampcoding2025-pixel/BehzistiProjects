import { ensureAppSchema, getAppPool, getAppSql } from "@/lib/db/app-db";

const PANEL_TABLES = [
  "dbo.ShebaPreprocess",
  "dbo.SayahMismatch",
  "dbo.ShebaReviewSave",
  "dbo.SayahScanJob",
  "dbo.DisketteExportPartition",
  "dbo.DisketteZihesabApproval",
] as const;

/** Remove panel-side rows that belong to one diskette transaction. */
export async function deleteTxnPanelArtifacts(
  family: "yarane" | "mostamari",
  trId: number,
): Promise<void> {
  if (!Number.isFinite(trId) || trId <= 0) return;
  await ensureAppSchema();
  const pool = await getAppPool();
  const sql = await getAppSql();
  for (const table of PANEL_TABLES) {
    try {
      const req = pool.request();
      req.input("id", sql.Int, trId);
      req.input("family", sql.NVarChar, family);
      await req.query(`
        IF OBJECT_ID(N'${table}', N'U') IS NOT NULL
        BEGIN
          DELETE FROM ${table}
          WHERE TransactionId = @id
            AND (Family = @family OR Family IS NULL)
        END
      `);
    } catch (err) {
      console.error(`[txn-cleanup] ${table} failed`, err);
      throw err;
    }
  }
}
