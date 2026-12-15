import { createRequire } from "module";
import { loadEnvLocal } from "./_load-env-local.mjs";

const require = createRequire(process.cwd() + "/package.json");
const env = loadEnvLocal(import.meta.url);
const sql = require("mssql/msnodesqlv8");

const host = env.PAYDISK_SQL_HOST || "10.1.0.155";
const db = env.PAYDISK_SQL_PROD_DATABASE || "DB_Mostamary";
const user = env.PAYDISK_SQL_WRITE_USER || env.PAYDISK_SQL_USER || "";
const pass =
  env.PAYDISK_SQL_WRITE_PASSWORD ||
  env.PAYDISK_SQL_PASSWORD ||
  (env.PAYDISK_SQL_PASSWORD_B64
    ? Buffer.from(env.PAYDISK_SQL_PASSWORD_B64, "base64").toString("utf8")
    : "");

const cs = `Driver={ODBC Driver 18 for SQL Server};Server=${host};Database=${db};Uid=${user};Pwd=${pass};Encrypt=yes;TrustServerCertificate=yes;`;
console.log("connect", host, db);

const pool = await new sql.ConnectionPool({
  connectionString: cs,
  connectionTimeout: 20000,
  requestTimeout: 90000,
}).connect();

const tx = await pool.request().query(`
  SELECT TOP 8
    t.Id,
    LEFT(t.Title, 60) AS Title,
    (
      SELECT COUNT_BIG(*) FROM dbo.PayedMakeOvers p WITH (NOLOCK)
      WHERE p.TransactionId = t.Id
    ) AS cnt,
    (
      SELECT SUM(CONVERT(bigint, ISNULL(p.LocalSubsidy,0)+ISNULL(p.UniverseSubsidy,0)))
      FROM dbo.PayedMakeOvers p WITH (NOLOCK) WHERE p.TransactionId = t.Id
    ) AS sumLU,
    (
      SELECT SUM(CONVERT(bigint, ISNULL(p.LocalSubsidy,0)))
      FROM dbo.PayedMakeOvers p WITH (NOLOCK) WHERE p.TransactionId = t.Id
    ) AS sumL,
    (
      SELECT SUM(CONVERT(bigint, ISNULL(p.UniverseSubsidy,0)))
      FROM dbo.PayedMakeOvers p WITH (NOLOCK) WHERE p.TransactionId = t.Id
    ) AS sumU,
    (
      SELECT MIN(p.MakeOverSupplyLocationId) FROM dbo.PayedMakeOvers p WITH (NOLOCK)
      WHERE p.TransactionId = t.Id
    ) AS supply
  FROM dbo.PayedTransaction t WITH (NOLOCK)
  WHERE EXISTS (
    SELECT 1 FROM dbo.PayedMakeOvers p WITH (NOLOCK)
    WHERE p.TransactionId = t.Id AND p.MakeOverSupplyLocationId = 51
  )
  ORDER BY t.Id DESC
`);
console.log(JSON.stringify(tx.recordset, null, 2));

// SP definition: does it RETURN something?
const sp = await pool.request().query(`
  SELECT TOP 1 OBJECT_DEFINITION(OBJECT_ID(N'dbo.CalculateMarakezYarane')) AS def
`);
const def = String(sp.recordset[0]?.def || "");
const hits = def
  .split(/\r?\n/)
  .filter((l) => /RETURN|LocalSubsidy|UniverseSubsidy|@return/i.test(l))
  .slice(0, 40);
console.log("SP hits:\n" + hits.join("\n"));

await pool.close();
