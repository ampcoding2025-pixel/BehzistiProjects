import { createRequire } from "module";
import { join } from "path";

const require = createRequire(join(process.cwd(), "package.json"));
const sql = require("mssql/msnodesqlv8");
const cs =
  "Driver={ODBC Driver 18 for SQL Server};Server=10.0.28.10;Database=DB_Mostamary;Trusted_Connection=Yes;Encrypt=yes;TrustServerCertificate=yes;";

const pool = await new sql.ConnectionPool({
  connectionString: cs,
  connectionTimeout: 20000,
  requestTimeout: 90000,
}).connect();

const r = await pool.request().query(`
  SELECT t.Id, t.Title, t.Ky, t.Year, t.UserRegistrarId, t.RegistrationDate,
         ru.UserID AS Registrar
  FROM dbo.PayedTransaction t WITH (NOLOCK)
  LEFT JOIN dbo.[User] ru ON ru.ID = t.UserRegistrarId
  WHERE t.Id IN (10837, 10841, 10840, 10839, 10838, 10823, 10812)
  ORDER BY t.Id DESC
`);
console.log("recent nursing txns", JSON.stringify(r.recordset, null, 2));

const u = await pool.request().query(`
  SELECT ID, UserID FROM dbo.[User] WITH (NOLOCK)
  WHERE ID IN (511012, 7, 324802)
`);
console.log("users", u.recordset);

const drafts = await pool.request().query(`
  SELECT TOP 30 Id, Title, Ky, Year, UserRegistrarId, RegistrationDate
  FROM dbo.PayedTransaction WITH (NOLOCK)
  WHERE Ky IS NULL AND RegistrationDate >= '2025-01-01'
  ORDER BY Id DESC
`);
console.log("recent drafts Ky=NULL", drafts.recordset);

// Simulate list filter for this operator: Ky IN (Mst_PARASTARI)
const visible = await pool.request().query(`
  SELECT TOP 10 Id, Title, Ky, Year, UserRegistrarId, RegistrationDate
  FROM dbo.PayedTransaction WITH (NOLOCK)
  WHERE Ky IN (N'Mst_PARASTARI')
  ORDER BY Id DESC
`);
console.log("list as spinal-only grant (Ky filter)", visible.recordset);

const hersVisible = await pool.request().query(`
  SELECT COUNT(*) AS cnt
  FROM dbo.PayedTransaction WITH (NOLOCK)
  WHERE UserRegistrarId = 324802 AND Ky IN (N'Mst_PARASTARI')
`);
const hersAll = await pool.request().query(`
  SELECT COUNT(*) AS cnt
  FROM dbo.PayedTransaction WITH (NOLOCK)
  WHERE UserRegistrarId = 324802
`);
console.log("her spinal Ky-filtered count", hersVisible.recordset[0]);
console.log("her all txn count", hersAll.recordset[0]);

await pool.close();
