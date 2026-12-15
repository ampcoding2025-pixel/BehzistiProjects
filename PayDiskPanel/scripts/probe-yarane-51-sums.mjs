import { createRequire } from "module";
import { loadEnvLocal } from "./_load-env-local.mjs";

const require = createRequire(process.cwd() + "/package.json");
loadEnvLocal(import.meta.url);
const sql = require("mssql/msnodesqlv8");

const targets = [
  {
    label: "lab",
    cs: "Driver={ODBC Driver 18 for SQL Server};Server=10.0.28.10;Database=DB_Mostamary;Trusted_Connection=Yes;Encrypt=yes;TrustServerCertificate=yes;",
  },
];

const env = loadEnvLocal(import.meta.url);
const host = env.PAYDISK_SQL_HOST || "10.1.0.155";
const db = env.PAYDISK_SQL_PROD_DATABASE || "DB_Mostamary";
const user = env.PAYDISK_SQL_WRITE_USER || env.PAYDISK_SQL_USER || "";
const pass =
  env.PAYDISK_SQL_WRITE_PASSWORD ||
  env.PAYDISK_SQL_PASSWORD ||
  (env.PAYDISK_SQL_WRITE_PASSWORD_B64
    ? Buffer.from(env.PAYDISK_SQL_WRITE_PASSWORD_B64, "base64").toString("utf8")
    : env.PAYDISK_SQL_PASSWORD_B64
      ? Buffer.from(env.PAYDISK_SQL_PASSWORD_B64, "base64").toString("utf8")
      : "");
if (user && pass) {
  targets.push({
    label: `prod ${host}`,
    cs: `Driver={ODBC Driver 18 for SQL Server};Server=${host};Database=${db};Uid=${user};Pwd=${pass};Encrypt=yes;TrustServerCertificate=yes;`,
  });
}

for (const t of targets) {
  console.log("\n====", t.label, "====");
  try {
    const pool = await new sql.ConnectionPool({
      connectionString: t.cs,
      connectionTimeout: 20000,
      requestTimeout: 120000,
    }).connect();

    const tx = await pool.request().query(`
      SELECT TOP 15
        t.Id,
        t.Title,
        t.Description,
        t.RegistrationDate,
        (
          SELECT COUNT_BIG(*) FROM dbo.PayedMakeOvers p WITH (NOLOCK)
          WHERE p.TransactionId = t.Id AND p.MakeOverSupplyLocationId = 51
        ) AS rows51,
        (
          SELECT COUNT_BIG(*) FROM dbo.PayedMakeOvers p WITH (NOLOCK)
          WHERE p.TransactionId = t.Id
        ) AS rowsAll,
        (
          SELECT SUM(CONVERT(bigint, ISNULL(p.LocalSubsidy,0) + ISNULL(p.UniverseSubsidy,0)))
          FROM dbo.PayedMakeOvers p WITH (NOLOCK)
          WHERE p.TransactionId = t.Id
        ) AS sumLocalPlusUniverse,
        (
          SELECT SUM(CONVERT(bigint, ISNULL(p.LocalSubsidy,0)))
          FROM dbo.PayedMakeOvers p WITH (NOLOCK)
          WHERE p.TransactionId = t.Id
        ) AS sumLocalOnly,
        (
          SELECT SUM(CONVERT(bigint, ISNULL(p.UniverseSubsidy,0)))
          FROM dbo.PayedMakeOvers p WITH (NOLOCK)
          WHERE p.TransactionId = t.Id
        ) AS sumUniverseOnly,
        (
          SELECT MIN(p.MakeOverSupplyLocationId)
          FROM dbo.PayedMakeOvers p WITH (NOLOCK)
          WHERE p.TransactionId = t.Id
        ) AS anySupply,
        (
          SELECT COUNT(DISTINCT p.MakeOverSupplyLocationId)
          FROM dbo.PayedMakeOvers p WITH (NOLOCK)
          WHERE p.TransactionId = t.Id
        ) AS supplyCount
      FROM dbo.PayedTransaction t WITH (NOLOCK)
      WHERE EXISTS (
        SELECT 1 FROM dbo.PayedMakeOvers p WITH (NOLOCK)
        WHERE p.TransactionId = t.Id AND p.MakeOverSupplyLocationId = 51
      )
      ORDER BY t.Id DESC
    `);
    console.log(JSON.stringify(tx.recordset, null, 2));

    // Also draft if present
    try {
      const draft = await pool.request().query(`
        SELECT TOP 5
          TransactionId AS Id,
          COUNT_BIG(*) AS rowsDraft,
          SUM(CONVERT(bigint, ISNULL(LocalSubsidy,0) + ISNULL(UniverseSubsidy,0))) AS sumLU
        FROM dbo.PayedMakeOvers_Draft WITH (NOLOCK)
        WHERE MakeOverSupplyLocationId = 51
        GROUP BY TransactionId
        ORDER BY TransactionId DESC
      `);
      console.log("DRAFT51", draft.recordset);
    } catch (e) {
      console.log("DRAFT skip", e.message);
    }

    await pool.close();
  } catch (e) {
    console.log("FAIL", e.message || e);
  }
}
