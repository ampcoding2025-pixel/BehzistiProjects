import { createRequire } from "module";
import { loadEnvLocal } from "./_load-env-local.mjs";

const require = createRequire(process.cwd() + "/package.json");
loadEnvLocal(import.meta.url);
const sql = require("mssql/msnodesqlv8");

const cs =
  "Driver={ODBC Driver 18 for SQL Server};Server=10.0.28.10;Database=DB_Mostamary;Trusted_Connection=Yes;Encrypt=yes;TrustServerCertificate=yes;";

const pool = await new sql.ConnectionPool({
  connectionString: cs,
  connectionTimeout: 15000,
  requestTimeout: 60000,
}).connect();
console.log("connected lab");

const r = await pool.request().query(`
  SELECT TOP 5 t.Id,
    (SELECT COUNT_BIG(*) FROM dbo.PayedMakeOvers p WITH (NOLOCK) WHERE p.TransactionId=t.Id) AS cnt,
    (SELECT SUM(CONVERT(bigint,ISNULL(p.LocalSubsidy,0)+ISNULL(p.UniverseSubsidy,0))) FROM dbo.PayedMakeOvers p WITH (NOLOCK) WHERE p.TransactionId=t.Id) AS sumLU,
    (SELECT SUM(CONVERT(bigint,ISNULL(p.LocalSubsidy,0))) FROM dbo.PayedMakeOvers p WITH (NOLOCK) WHERE p.TransactionId=t.Id) AS sumL,
    (SELECT SUM(CONVERT(bigint,ISNULL(p.UniverseSubsidy,0))) FROM dbo.PayedMakeOvers p WITH (NOLOCK) WHERE p.TransactionId=t.Id) AS sumU
  FROM dbo.PayedTransaction t WITH (NOLOCK)
  WHERE EXISTS (
    SELECT 1 FROM dbo.PayedMakeOvers p WITH (NOLOCK)
    WHERE p.TransactionId=t.Id AND p.MakeOverSupplyLocationId=51
  )
  ORDER BY t.Id DESC
`);
console.log(JSON.stringify(r.recordset, null, 2));

const sp = await pool.request().query(`
  SELECT OBJECT_DEFINITION(OBJECT_ID(N'dbo.CalculateMarakezYarane')) AS d
`);
const def = String(sp.recordset[0]?.d || "");
console.log("SP len", def.length);
for (const l of def.split(/\r?\n/)) {
  if (/RETURN|LocalSubsidy|UniverseSubsidy|@@ROWCOUNT|RETURN /i.test(l)) {
    console.log(l.trim());
  }
}

await pool.close();
console.log("done");
