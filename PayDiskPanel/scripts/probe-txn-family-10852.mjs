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
  requestTimeout: 30000,
}).connect();

const id = 10852;
const r = await pool.request().input("id", sql.Int, id).query(`
  SELECT
    (SELECT COUNT(*) FROM dbo.PayedTransaction WITH (NOLOCK) WHERE Id=@id) AS inPayedTxn,
    (SELECT COUNT(*) FROM dbo.MakeOverTransactions WITH (NOLOCK) WHERE Id=@id) AS inMakeOver,
    (SELECT TOP 1 Ky FROM dbo.PayedTransaction WITH (NOLOCK) WHERE Id=@id) AS Ky,
    (SELECT COUNT(*) FROM dbo.PayedContinusPayment WITH (NOLOCK) WHERE TransactionId=@id) AS payRows
`);
console.log(r.recordset[0]);
await pool.close();
