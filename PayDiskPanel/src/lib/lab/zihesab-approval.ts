import { ensureAppSchema, getAppPool, getAppSql } from "@/lib/db/app-db";

const TABLE = "dbo.DisketteZihesabApproval";
let ready: Promise<void> | null = null;

async function ensureTable() {
  if (!ready) {
    ready = (async () => {
      await ensureAppSchema();
      const pool = await getAppPool();
      await pool.request().query(`
        IF OBJECT_ID(N'${TABLE}', N'U') IS NULL
        BEGIN
          CREATE TABLE ${TABLE} (
            Family nvarchar(20) NOT NULL,
            TransactionId int NOT NULL,
            WrittenBy nvarchar(80) NULL,
            WrittenAt datetime NOT NULL CONSTRAINT DF_DisketteZihesab_Written DEFAULT (GETDATE()),
            ApprovedBy nvarchar(80) NULL,
            ApprovedAt datetime NULL,
            CONSTRAINT PK_DisketteZihesabApproval PRIMARY KEY (Family, TransactionId)
          );
        END
      `);
    })().catch((err) => {
      ready = null;
      throw err;
    });
  }
  await ready;
}

/** Old approved transactions have no row and stay approved. A new main-table write creates a pending row. */
export async function isZihesabApproved(family: "yarane" | "mostamari", trId: number): Promise<boolean> {
  await ensureTable();
  const pool = await getAppPool();
  const sql = await getAppSql();
  const req = pool.request();
  req.input("family", sql.NVarChar, family);
  req.input("trId", sql.Int, trId);
  const rs = await req.query(`
    SELECT ApprovedAt
    FROM ${TABLE}
    WHERE Family = @family AND TransactionId = @trId
  `);
  const row = rs.recordset[0] as { ApprovedAt?: Date | null } | undefined;
  if (!row) return true;
  return !!row.ApprovedAt;
}

export async function markZihesabPending(
  family: "yarane" | "mostamari",
  trId: number,
  actor: string,
): Promise<void> {
  await ensureTable();
  const pool = await getAppPool();
  const sql = await getAppSql();
  const req = pool.request();
  req.input("family", sql.NVarChar, family);
  req.input("trId", sql.Int, trId);
  req.input("actor", sql.NVarChar, actor || "");
  await req.query(`
    MERGE ${TABLE} AS target
    USING (SELECT @family AS Family, @trId AS TransactionId) AS src
      ON target.Family = src.Family AND target.TransactionId = src.TransactionId
    WHEN MATCHED THEN UPDATE SET
      WrittenBy = @actor,
      WrittenAt = GETDATE(),
      ApprovedBy = NULL,
      ApprovedAt = NULL
    WHEN NOT MATCHED THEN INSERT (Family, TransactionId, WrittenBy, WrittenAt)
      VALUES (@family, @trId, @actor, GETDATE());
  `);
}

export async function approveZihesab(
  family: "yarane" | "mostamari",
  trId: number,
  actor: string,
): Promise<void> {
  await ensureTable();
  const pool = await getAppPool();
  const sql = await getAppSql();
  const req = pool.request();
  req.input("family", sql.NVarChar, family);
  req.input("trId", sql.Int, trId);
  req.input("actor", sql.NVarChar, actor || "");
  await req.query(`
    MERGE ${TABLE} AS target
    USING (SELECT @family AS Family, @trId AS TransactionId) AS src
      ON target.Family = src.Family AND target.TransactionId = src.TransactionId
    WHEN MATCHED THEN UPDATE SET
      ApprovedBy = @actor,
      ApprovedAt = GETDATE()
    WHEN NOT MATCHED THEN INSERT (Family, TransactionId, WrittenBy, WrittenAt, ApprovedBy, ApprovedAt)
      VALUES (@family, @trId, @actor, GETDATE(), @actor, GETDATE());
  `);
}
