/**
 * Diagnose why mostamari #10846 diskette may fail (live vs draft, payable rows).
 */
import { createRequire } from "module";
import { loadEnvLocal } from "./_load-env-local.mjs";

const require = createRequire(process.cwd() + "/package.json");
const env = loadEnvLocal(import.meta.url);
const sql = require("mssql/msnodesqlv8");
const TR = 10846;

function passFromEnv() {
  return (
    env.PAYDISK_SQL_WRITE_PASSWORD ||
    env.PAYDISK_SQL_PASSWORD ||
    (env.PAYDISK_SQL_WRITE_PASSWORD_B64
      ? Buffer.from(env.PAYDISK_SQL_WRITE_PASSWORD_B64, "base64").toString("utf8")
      : env.PAYDISK_SQL_PASSWORD_B64
        ? Buffer.from(env.PAYDISK_SQL_PASSWORD_B64, "base64").toString("utf8")
        : "")
  );
}

const target = (env.PAYDISK_DB_TARGET || "prod").toLowerCase();
let cs;
if (target === "test" || target === "lab") {
  const host = env.PAYDISK_TEST_SQL_HOST || "10.0.28.10";
  const db = env.PAYDISK_TEST_SQL_DATABASE || "DB_Mostamary";
  cs =
    env.PAYDISK_TEST_SQL_CONNECTION ||
    `Driver={ODBC Driver 18 for SQL Server};Server=${host};Database=${db};Trusted_Connection=Yes;Encrypt=yes;TrustServerCertificate=yes;`;
  console.log("TARGET lab", host, db);
} else {
  const host = env.PAYDISK_SQL_HOST || "10.1.0.155";
  const db = env.PAYDISK_SQL_PROD_DATABASE || "DB_Mostamary";
  const user = env.PAYDISK_SQL_WRITE_USER || env.PAYDISK_SQL_USER || "";
  const pass = passFromEnv();
  cs = `Driver={ODBC Driver 18 for SQL Server};Server=${host};Database=${db};Uid=${user};Pwd=${pass};Encrypt=yes;TrustServerCertificate=yes;`;
  console.log("TARGET prod", host, db, "as", user);
}

const pool = await new sql.ConnectionPool({
  connectionString: cs,
  connectionTimeout: 20000,
  requestTimeout: 120000,
}).connect();

try {
  const hdr = await pool.request().query(`
    SELECT Id, Title, Ky, Year, Description, FileName, ListToken, ExportToken,
           AcceptorUserId, AcceptanceDateTime, UserRegistrarId
    FROM dbo.PayedTransaction WITH (NOLOCK)
    WHERE Id = ${TR}
  `);
  console.log("header", hdr.recordset[0]);

  const counts = await pool.request().query(`
    SELECT
      (SELECT COUNT_BIG(*) FROM dbo.PayedContinusPayment WITH (NOLOCK) WHERE TransactionId=${TR}) AS live,
      (SELECT COUNT_BIG(*) FROM dbo.PayedContinusPayment_Draft WITH (NOLOCK) WHERE TransactionId=${TR}) AS draft
  `);
  console.log("counts", counts.recordset[0]);

  // IsNotPaid column?
  const col = await pool.request().query(`
    SELECT COL_LENGTH(N'dbo.PayedContinusPayment', N'IsNotPaid') AS len
  `);
  console.log("IsNotPaid col length", col.recordset[0]?.len);

  if (col.recordset[0]?.len != null) {
    const pay = await pool.request().query(`
      SELECT
        SUM(CASE WHEN ISNULL(IsNotPaid,0)=0 THEN 1 ELSE 0 END) AS payable,
        SUM(CASE WHEN ISNULL(IsNotPaid,0)=1 THEN 1 ELSE 0 END) AS held,
        COUNT_BIG(*) AS total
      FROM dbo.PayedContinusPayment WITH (NOLOCK)
      WHERE TransactionId = ${TR}
    `);
    console.log("payable split", pay.recordset[0]);
  }

  const sample = await pool.request().query(`
    SELECT TOP 5 Id, PersonId, AccountNumber, Money, SupplyLocationId
    FROM dbo.PayedContinusPayment WITH (NOLOCK)
    WHERE TransactionId = ${TR}
    ORDER BY Id
  `);
  console.log("live sample", sample.recordset);

  const draftSample = await pool.request().query(`
    SELECT TOP 5 Id, PersonId, AccountNumber, Money, SupplyLocationId
    FROM dbo.PayedContinusPayment_Draft WITH (NOLOCK)
    WHERE TransactionId = ${TR}
    ORDER BY Id
  `);
  console.log("draft sample", draftSample.recordset);
} finally {
  await pool.close();
}
