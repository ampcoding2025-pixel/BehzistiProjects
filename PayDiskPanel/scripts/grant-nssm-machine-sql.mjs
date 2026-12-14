/**
 * Grant NSSM machine account (LocalSystem → DOMAIN\COMPUTER$) access to
 * lab DB_Mostamary + App DB PayDiskPanel on 10.0.28.10.
 * Run as a Windows user that already has SQL admin on that host.
 */
import { createRequire } from "module";
import { join } from "path";
import { pathToFileURL } from "url";

const require = createRequire(import.meta.url);
const os = require("os");

const host = "10.0.28.10";
const machine = os.hostname().split(".")[0].toUpperCase();
const domain = (process.env.USERDOMAIN || "BEHZISTI").toUpperCase();
const login = `${domain}\\${machine}$`;

const href = pathToFileURL(join(process.cwd(), "src/lib/db/sql-drivers.cjs")).href;
const mod = (await import(href)).default ?? (await import(href));
const sql = mod.loadWindows();

const cs =
  "Driver={ODBC Driver 17 for SQL Server};Server=10.0.28.10;Database=master;Trusted_Connection=Yes;TrustServerCertificate=Yes;";

console.log("Granting SQL access to", login);

const pool = await new sql.ConnectionPool({
  connectionString: cs,
  connectionTimeout: 15000,
}).connect();

const q = `
IF NOT EXISTS (SELECT 1 FROM sys.server_principals WHERE name = N'${login.replace(/'/g, "''")}')
BEGIN
  CREATE LOGIN [${login}] FROM WINDOWS;
END

USE [DB_Mostamary];
IF NOT EXISTS (SELECT 1 FROM sys.database_principals WHERE name = N'${login.replace(/'/g, "''")}')
BEGIN
  CREATE USER [${login}] FOR LOGIN [${login}];
END
ALTER ROLE db_owner ADD MEMBER [${login}];

USE [PayDiskPanel];
IF NOT EXISTS (SELECT 1 FROM sys.database_principals WHERE name = N'${login.replace(/'/g, "''")}')
BEGIN
  CREATE USER [${login}] FOR LOGIN [${login}];
END
ALTER ROLE db_owner ADD MEMBER [${login}];

SELECT SUSER_SNAME() AS ranAs, N'${login.replace(/'/g, "''")}' AS grantedLogin;
`;

try {
  const rs = await pool.request().query(q);
  console.log("OK", rs.recordset);
} catch (e) {
  console.error("FAIL", e.message);
  process.exitCode = 1;
} finally {
  await pool.close();
}
