/** Probe lab ODBC strings (Windows auth only — no .env secrets). */
import { join } from "path";
import { pathToFileURL } from "url";

const href = pathToFileURL(join(process.cwd(), "src/lib/db/sql-drivers.cjs")).href;
const mod = (await import(href)).default ?? (await import(href));
const sql = mod.loadWindows();

const candidates = [
  "Driver={ODBC Driver 17 for SQL Server};Server=10.0.28.10;Database=DB_Mostamary;Trusted_Connection=Yes;TrustServerCertificate=Yes;LoginTimeout=10;",
  "Driver={ODBC Driver 17 for SQL Server};Server=10.0.28.10;Database=DB_Mostamary;Trusted_Connection=Yes;LoginTimeout=10;",
  "Driver={ODBC Driver 17 for SQL Server};Server=10.0.28.10;Database=DB_Mostamary;Trusted_Connection=Yes;Encrypt=No;LoginTimeout=10;",
  "Driver={ODBC Driver 17 for SQL Server};Server=10.0.28.10;Database=DB_Mostamary;Trusted_Connection=Yes;Encrypt=yes;TrustServerCertificate=yes;LoginTimeout=10;",
  "Driver={ODBC Driver 18 for SQL Server};Server=10.0.28.10;Database=DB_Mostamary;Trusted_Connection=Yes;Encrypt=yes;TrustServerCertificate=yes;LoginTimeout=10;",
  "Driver={ODBC Driver 18 for SQL Server};Server=10.0.28.10;Database=DB_Mostamary;Trusted_Connection=Yes;TrustServerCertificate=Yes;LoginTimeout=10;",
];

for (const cs of candidates) {
  const short = cs.replace(/Pwd=[^;]+/gi, "Pwd=***");
  try {
    const pool = await sql.connect({ connectionString: cs, connectionTimeout: 8000 });
    const r = await pool.request().query("SELECT 1 AS ok, DB_NAME() AS db");
    console.log("OK ", short);
    console.log("   ", JSON.stringify(r.recordset));
    await pool.close();
  } catch (e) {
    console.log("FAIL", short);
    console.log("   ", e.message);
  }
}
