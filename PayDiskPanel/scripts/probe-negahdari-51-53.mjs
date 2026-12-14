import { createRequire } from "module";
import { loadEnvLocal } from "./_load-env-local.mjs";

const require = createRequire(process.cwd() + "/package.json");
loadEnvLocal(import.meta.url);
const sql = require("mssql/msnodesqlv8");

const cs =
  "Driver={ODBC Driver 18 for SQL Server};Server=10.0.28.10;Database=DB_Mostamary;Trusted_Connection=Yes;Encrypt=yes;TrustServerCertificate=yes;";

const pool = await new sql.ConnectionPool({
  connectionString: cs,
  connectionTimeout: 20000,
  requestTimeout: 120000,
}).connect();

const procs = await pool.request().query(`
  SELECT name FROM sys.procedures WITH (NOLOCK)
  WHERE name LIKE N'%Calculate%'
     OR name LIKE N'%Negah%'
     OR name LIKE N'%Farzand%'
     OR name LIKE N'%Emdad%'
  ORDER BY name
`);
console.log("PROCS", procs.recordset.map((r) => r.name).join("\n"));

const mods = await pool.request().query(`
  SELECT OBJECT_NAME(object_id) AS procName
  FROM sys.sql_modules WITH (NOLOCK)
  WHERE definition LIKE N'%ContinusPaymentSupplyLocationId = 51%'
     OR definition LIKE N'%ContinusPaymentSupplyLocationId = 52%'
     OR definition LIKE N'%ContinusPaymentSupplyLocationId = 53%'
     OR definition LIKE N'%IN (51,52,53)%'
     OR definition LIKE N'%IN (51, 52, 53)%'
`);
console.log("MOD_HITS", mods.recordset);

const cp = await pool.request().query(`
  SELECT ContinusPaymentSupplyLocationId AS Id, COUNT_BIG(*) AS cnt
  FROM dbo.ContinusPayment WITH (NOLOCK)
  WHERE ContinusPaymentSupplyLocationId IN (51,52,53)
  GROUP BY ContinusPaymentSupplyLocationId
`);
console.log("CP_ROWS", cp.recordset);

const pay = await pool.request().query(`
  SELECT SupplyLocationId AS Id, COUNT_BIG(*) AS cnt
  FROM dbo.PayedContinusPayment WITH (NOLOCK)
  WHERE SupplyLocationId IN (51,52,53)
  GROUP BY SupplyLocationId
`);
console.log("PAYED", pay.recordset);

const ky = await pool.request().query(`
  SELECT TOP 20 Ky, COUNT(*) AS cnt, MAX(Title) AS sampleTitle
  FROM dbo.PayedTransaction WITH (NOLOCK)
  WHERE Title LIKE N'%نگهدار%'
     OR Title LIKE N'%زیست%'
     OR Title LIKE N'%جد پدر%'
     OR Title LIKE N'%جایگزین%'
  GROUP BY Ky
  ORDER BY cnt DESC
`);
console.log("KY", ky.recordset);

await pool.close();
