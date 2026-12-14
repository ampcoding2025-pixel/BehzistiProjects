/** Reset PayDiskApp password without # (dotenv truncates at #) and patch .env.local */
import { readFileSync, writeFileSync } from "fs";
import { join } from "path";
import { pathToFileURL } from "url";

const LOGIN = "PayDiskApp";
const PASSWORD = "PdAppSafe2024Xx1";

const href = pathToFileURL(join(process.cwd(), "src/lib/db/sql-drivers.cjs")).href;
const mod = (await import(href)).default ?? (await import(href));
const sql = mod.loadWindows();

const adminCs =
  "Driver={ODBC Driver 17 for SQL Server};Server=10.0.28.10;Database=master;Trusted_Connection=Yes;TrustServerCertificate=Yes;";

const admin = await new sql.ConnectionPool({
  connectionString: adminCs,
  connectionTimeout: 15000,
}).connect();

await admin.request().query(`
IF NOT EXISTS (SELECT 1 FROM sys.server_principals WHERE name = N'${LOGIN}')
  CREATE LOGIN [${LOGIN}] WITH PASSWORD = N'${PASSWORD}', CHECK_POLICY = OFF;
ELSE
BEGIN
  ALTER LOGIN [${LOGIN}] WITH PASSWORD = N'${PASSWORD}', CHECK_POLICY = OFF;
  ALTER LOGIN [${LOGIN}] ENABLE;
END
`);
for (const db of ["PayDiskPanel", "DB_Mostamary"]) {
  await admin.request().query(`
USE [${db}];
IF NOT EXISTS (SELECT 1 FROM sys.database_principals WHERE name = N'${LOGIN}')
  CREATE USER [${LOGIN}] FOR LOGIN [${LOGIN}];
IF IS_ROLEMEMBER(N'db_owner', N'${LOGIN}') = 0
  ALTER ROLE db_owner ADD MEMBER [${LOGIN}];
`);
}
await admin.close();

const appCs = `Driver={ODBC Driver 17 for SQL Server};Server=10.0.28.10;Database=PayDiskPanel;Uid=${LOGIN};Pwd=${PASSWORD};TrustServerCertificate=Yes;`;
const app = await new sql.ConnectionPool({
  connectionString: appCs,
  connectionTimeout: 15000,
}).connect();
const v = await app.request().query("SELECT SUSER_SNAME() AS u, DB_NAME() AS db");
console.log("sql-auth ok", v.recordset);
await app.close();

let env = readFileSync(".env.local", "utf8");
const line = `PAYDISK_APP_SQL_CONNECTION=Driver={ODBC Driver 17 for SQL Server};Server=10.0.28.10;Database=PayDiskPanel;Uid=${LOGIN};Pwd=${PASSWORD};TrustServerCertificate=Yes;`;
if (/^PAYDISK_APP_SQL_CONNECTION=/m.test(env)) {
  env = env.replace(/^PAYDISK_APP_SQL_CONNECTION=.*$/m, line);
} else {
  env += `\n${line}\n`;
}
writeFileSync(".env.local", env);
console.log("env updated");
