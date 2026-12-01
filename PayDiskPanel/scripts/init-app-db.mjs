/**
 * Create/upgrade PayDiskPanel app database on lab SQL (10.0.28.10).
 * Uses Windows auth (same as PAYDISK_TEST_SQL_CONNECTION).
 */
import { readFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { loadEnvLocal } from "./_load-env-local.mjs";

const env = loadEnvLocal(import.meta.url);
const __dirname = dirname(fileURLToPath(import.meta.url));
const sqlFile = join(__dirname, "sql", "init-PayDiskPanel-db.sql");
const raw = readFileSync(sqlFile, "utf8");

const host = env.PAYDISK_APP_SQL_HOST || env.PAYDISK_TEST_SQL_HOST || "10.0.28.10";
const driver =
  env.PAYDISK_TEST_SQL_ODBC_DRIVER || "ODBC Driver 17 for SQL Server";
const baseConn =
  env.PAYDISK_APP_SQL_CONNECTION ||
  env.PAYDISK_TEST_SQL_CONNECTION ||
  `Driver={${driver}};Server=${host};Database=master;Trusted_Connection=Yes;TrustServerCertificate=Yes;LoginTimeout=15;`;

const masterConn = baseConn
  .replace(/Database=[^;]+/i, "Database=master")
  .replace(/Initial Catalog=[^;]+/i, "Initial Catalog=master");

const sqlW = (await import("mssql/msnodesqlv8.js")).default;
const pool = await sqlW.connect({
  connectionString: masterConn,
  options: { trustedConnection: true },
});

// Split on GO batches
const batches = raw
  .split(/^\s*GO\s*$/gim)
  .map((b) => b.trim())
  .filter(Boolean);

for (const batch of batches) {
  const preview = batch.replace(/\s+/g, " ").slice(0, 80);
  try {
    await pool.request().query(batch);
    console.log("OK:", preview);
  } catch (e) {
    console.error("FAIL:", preview);
    console.error(e.message);
    await pool.close();
    process.exit(1);
  }
}

const check = await pool.request().query(`
  USE [PayDiskPanel];
  SELECT DB_NAME() AS db,
         (SELECT COUNT(*) FROM dbo.AppSchemaVersion) AS ver_rows,
         (SELECT TOP 1 Version FROM dbo.AppSchemaVersion ORDER BY Id) AS version,
         OBJECT_ID(N'dbo.MostamariPayHold', N'U') AS hold_oid,
         OBJECT_ID(N'dbo.AppAuditLog', N'U') AS audit_oid;
`);
console.log("verify", check.recordset[0]);
await pool.close();
console.log("PayDiskPanel app DB ready on", host);
