import { createRequire } from "module";
import { loadEnvLocal } from "./_load-env-local.mjs";

const require = createRequire(process.cwd() + "/package.json");
const env = loadEnvLocal(import.meta.url);
const sql = require("mssql/msnodesqlv8");

/** Prefer HQ Mostamary (trusted) — AmarDB catalog lives there as views/tables too. */
const host = env.PAYDISK_TEST_SQL_HOST || "10.0.28.10";
const db = env.PAYDISK_TEST_SQL_DATABASE || "DB_Mostamary";
const cs = `Driver={ODBC Driver 18 for SQL Server};Server=${host};Database=${db};Trusted_Connection=Yes;Encrypt=yes;TrustServerCertificate=yes;`;

console.log("connect", host, db, "trusted");

const pool = await new sql.ConnectionPool({
  connectionString: cs,
  connectionTimeout: 20000,
  requestTimeout: 60000,
}).connect();

const cp = await pool.request().query(`
  SELECT ContinusPaymentSupplyLocationId AS Id,
         ContinusPaymentSupplyLocationTitle AS Title
  FROM dbo.ContinusPaymentSupplyLocation WITH (NOLOCK)
  WHERE ContinusPaymentSupplyLocationId IN (51,52,53)
     OR ContinusPaymentSupplyLocationTitle LIKE N'%نگهدار%'
     OR ContinusPaymentSupplyLocationTitle LIKE N'%زیست%'
     OR ContinusPaymentSupplyLocationTitle LIKE N'%جد پدر%'
     OR ContinusPaymentSupplyLocationTitle LIKE N'%جایگزین%'
     OR ContinusPaymentSupplyLocationTitle LIKE N'%سرپرست%'
  ORDER BY ContinusPaymentSupplyLocationId
`);
console.log("ContinusPaymentSupplyLocation hits", JSON.stringify(cp.recordset, null, 2));

const mo = await pool.request().query(`
  SELECT MakeOverSupplyLocationId AS Id,
         MakeOverSupplyLocationTitle AS Title,
         MakeOverSuplyLocationKeyword AS Kw
  FROM dbo.MakeOverSupplyLocation WITH (NOLOCK)
  WHERE MakeOverSupplyLocationId IN (51,52,53)
     OR MakeOverSupplyLocationTitle LIKE N'%نگهدار%'
     OR MakeOverSupplyLocationTitle LIKE N'%زیست%'
     OR MakeOverSupplyLocationTitle LIKE N'%جد پدر%'
     OR MakeOverSupplyLocationTitle LIKE N'%جایگزین%'
     OR MakeOverSupplyLocationTitle LIKE N'%سرپرست%'
  ORDER BY MakeOverSupplyLocationId
`);
console.log("MakeOverSupplyLocation hits", JSON.stringify(mo.recordset, null, 2));

const idsOnly = await pool.request().query(`
  SELECT 'CP' AS Src, ContinusPaymentSupplyLocationId AS Id,
         ContinusPaymentSupplyLocationTitle AS Title
  FROM dbo.ContinusPaymentSupplyLocation WITH (NOLOCK)
  WHERE ContinusPaymentSupplyLocationId IN (51,52,53)
  UNION ALL
  SELECT 'MO', MakeOverSupplyLocationId, MakeOverSupplyLocationTitle
  FROM dbo.MakeOverSupplyLocation WITH (NOLOCK)
  WHERE MakeOverSupplyLocationId IN (51,52,53)
  ORDER BY Id, Src
`);
console.log("Exact 51/52/53", JSON.stringify(idsOnly.recordset, null, 2));

await pool.close();
