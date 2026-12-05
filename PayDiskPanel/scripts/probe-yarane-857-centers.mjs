import { pathToFileURL } from "url";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { loadEnvLocal } from "./_load-env-local.mjs";

const env = loadEnvLocal(import.meta.url);
for (const [k, v] of Object.entries(env)) {
  if (process.env[k] == null) process.env[k] = v;
}

const root = dirname(fileURLToPath(import.meta.url));
const href = pathToFileURL(join(root, "../src/lib/db/sql-drivers.cjs")).href;
const drivers = await import(href);
const sql = (drivers.default || drivers).loadWindows();
const base =
  process.env.PAYDISK_TEST_SQL_CONNECTION ||
  `Driver={ODBC Driver 17 for SQL Server};Server=${process.env.PAYDISK_TEST_SQL_HOST || "10.0.28.10"};Database=DB_Mostamary;Trusted_Connection=Yes;TrustServerCertificate=Yes;LoginTimeout=15;`;
const conn = base
  .replace(/Database=[^;]+/i, "Database=DB_Mostamary")
  .replace(/Initial Catalog=[^;]+/i, "Initial Catalog=DB_Mostamary");

const pool = await sql.connect({
  connectionString: conn,
  options: { trustedConnection: true },
});
const id = 857;

for (const table of ["dbo.PayedMakeOvers", "dbo.PayedMakeOvers_Draft"]) {
  try {
    const rs = await pool
      .request()
      .input("id", sql.Int, id)
      .query(
        `SELECT COUNT(*) AS c, COUNT(DISTINCT CenterId) AS centers FROM ${table} WITH (NOLOCK) WHERE TransactionId=@id`,
      );
    console.log(table, rs.recordset[0]);
  } catch (e) {
    console.log(table, "ERR", e.message);
  }
}

const c = await pool.request().input("id", sql.Int, id).query(`
  SELECT TOP 8
    cntr.CenterId,
    LEFT(cntr.CenterTitle, 40) AS title,
    LEFT(ISNULL(cntr.IBN, ''), 34) AS ibn,
    LEFT(ISNULL(cntr.Account, ''), 34) AS acc,
    LEFT(ISNULL(cntr.NationalId, ''), 20) AS nid,
    cntr.IsPersonal
  FROM dbo.PayedMakeOvers p WITH (NOLOCK)
  INNER JOIN dbo.Center cntr ON cntr.CenterId = p.CenterId
  WHERE p.TransactionId = @id
`);
console.log("live sample", c.recordset);

const d = await pool.request().input("id", sql.Int, id).query(`
  SELECT TOP 8
    cntr.CenterId,
    LEFT(ISNULL(cntr.IBN, ''), 34) AS ibn,
    LEFT(ISNULL(cntr.Account, ''), 34) AS acc,
    LEFT(ISNULL(cntr.NationalId, ''), 20) AS nid
  FROM dbo.PayedMakeOvers_Draft p WITH (NOLOCK)
  INNER JOIN dbo.Center cntr ON cntr.CenterId = p.CenterId
  WHERE p.TransactionId = @id
`).catch((e) => ({ recordset: [], err: e.message }));
console.log("draft sample", d.recordset || d);

const s = await pool.request().input("sid", sql.Int, 39).query(`
  SELECT COUNT(DISTINCT p.CenterId) AS centers
  FROM dbo.PayedMakeOvers p WITH (NOLOCK)
  WHERE p.MakeOverSupplyLocationId = @sid
`);
console.log("supply39 centers", s.recordset[0]);

const withIbn = await pool.request().input("id", sql.Int, id).query(`
  SELECT
    SUM(CASE WHEN cntr.IBN IS NOT NULL AND LTRIM(RTRIM(cntr.IBN)) <> N'' THEN 1 ELSE 0 END) AS withIbn,
    SUM(CASE WHEN cntr.Account IS NOT NULL AND LTRIM(RTRIM(cntr.Account)) <> N'' THEN 1 ELSE 0 END) AS withAcc,
    SUM(CASE WHEN cntr.NationalId IS NOT NULL AND LTRIM(RTRIM(cntr.NationalId)) <> N'' THEN 1 ELSE 0 END) AS withNid,
    COUNT(DISTINCT cntr.CenterId) AS centers
  FROM dbo.PayedMakeOvers p WITH (NOLOCK)
  INNER JOIN dbo.Center cntr ON cntr.CenterId = p.CenterId
  WHERE p.TransactionId = @id
`);
console.log("ibn/nid stats", withIbn.recordset[0]);

await pool.close();
