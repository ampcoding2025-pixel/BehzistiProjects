import { join } from "path";
import { pathToFileURL } from "url";

const href = pathToFileURL(join(process.cwd(), "src/lib/db/sql-drivers.cjs")).href;
const mod = (await import(href)).default ?? (await import(href));
const sql = mod.loadWindows();
const cs =
  "Driver={ODBC Driver 17 for SQL Server};Server=10.0.28.10;Database=PayDiskPanel;Trusted_Connection=Yes;TrustServerCertificate=Yes;";
const p = await new sql.ConnectionPool({
  connectionString: cs,
  connectionTimeout: 15000,
}).connect();
const r = await p.request().query(`
  SELECT Username, Role, IsEnabled FROM dbo.PanelUser
  WHERE Username LIKE N'%faraj%' OR Username LIKE N'%tehran%'
`);
console.log("users", r.recordset);
const n = await p.request().query(`SELECT COUNT(*) AS n FROM dbo.PanelUser`);
console.log("total PanelUser", n.recordset);
await p.close();
