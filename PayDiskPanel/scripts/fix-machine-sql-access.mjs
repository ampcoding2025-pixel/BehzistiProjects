/** Re-grant + verify BEHZISTI\COMPUTER$ on 10.0.28.10 */
import { createRequire } from "module";
import { join } from "path";
import { pathToFileURL } from "url";

const require = createRequire(import.meta.url);
const os = require("os");

const machine = os.hostname().split(".")[0].toUpperCase();
const domain = (process.env.USERDOMAIN || "BEHZISTI").toUpperCase();
const login = `${domain}\\${machine}$`;
const loginSql = login.replace(/]/g, "]]");

const href = pathToFileURL(join(process.cwd(), "src/lib/db/sql-drivers.cjs")).href;
const mod = (await import(href)).default ?? (await import(href));
const sql = mod.loadWindows();

const cs =
  "Driver={ODBC Driver 17 for SQL Server};Server=10.0.28.10;Database=master;Trusted_Connection=Yes;TrustServerCertificate=Yes;";

const pool = await new sql.ConnectionPool({
  connectionString: cs,
  connectionTimeout: 15000,
}).connect();

console.log("admin as", (await pool.request().query("SELECT SUSER_SNAME() AS u")).recordset);

await pool.request().query(`
IF NOT EXISTS (SELECT 1 FROM sys.server_principals WHERE name = N'${login.replace(/'/g, "''")}')
  CREATE LOGIN [${loginSql}] FROM WINDOWS;
ELSE
  ALTER LOGIN [${loginSql}] ENABLE;

USE [master];
GRANT CONNECT SQL TO [${loginSql}];
`);

for (const db of ["DB_Mostamary", "PayDiskPanel"]) {
  await pool.request().query(`
USE [${db}];
IF NOT EXISTS (SELECT 1 FROM sys.database_principals WHERE name = N'${login.replace(/'/g, "''")}')
  CREATE USER [${loginSql}] FOR LOGIN [${loginSql}];
IF IS_ROLEMEMBER(N'db_owner', N'${login.replace(/'/g, "''")}') = 0
  ALTER ROLE db_owner ADD MEMBER [${loginSql}];
`);
  console.log("granted db_owner on", db);
}

const check = await pool.request().query(`
SELECT name, type_desc, is_disabled
FROM sys.server_principals
WHERE name = N'${login.replace(/'/g, "''")}'
`);
console.log("server principal:", check.recordset);

await pool.close();
console.log("done for", login);
