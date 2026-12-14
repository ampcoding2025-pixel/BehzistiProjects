import { createRequire } from "module";
import { join } from "path";

const require = createRequire(join(process.cwd(), "package.json"));
const sql = require("mssql/msnodesqlv8");
const cs =
  "Driver={ODBC Driver 18 for SQL Server};Server=10.0.28.10;Database=DB_Mostamary;Trusted_Connection=Yes;Encrypt=yes;TrustServerCertificate=yes;";

const pool = await new sql.ConnectionPool({
  connectionString: cs,
  connectionTimeout: 20000,
  requestTimeout: 60000,
}).connect();

const r = await pool.request().query(`
  SELECT t.Id, t.Title, t.Ky, t.Year, t.UserRegistrarId, t.RegistrationDate,
         t.AcceptorUserId, t.AcceptanceDateTime, ru.UserID AS Registrar
  FROM dbo.PayedTransaction t WITH (NOLOCK)
  LEFT JOIN dbo.[User] ru ON ru.ID = t.UserRegistrarId
  WHERE t.Id BETWEEN 10830 AND 10845
  ORDER BY t.Id DESC
`);
console.log(JSON.stringify(r.recordset, null, 2));
await pool.close();
