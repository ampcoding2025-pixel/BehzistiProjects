/**
 * Create SQL login PayDiskApp on 10.0.28.10 for NSSM (LocalSystem can't use Windows auth reliably).
 */
import { createHash, randomBytes } from "crypto";
import { readFileSync, writeFileSync } from "fs";
import { join } from "path";
import { pathToFileURL } from "url";

const LOGIN = "PayDiskApp";
const PASSWORD =
  process.env.PAYDISK_APP_SQL_PASSWORD ||
  `PdApp#${randomBytes(4).toString("hex")}A1`;

const href = pathToFileURL(join(process.cwd(), "src/lib/db/sql-drivers.cjs")).href;
const mod = (await import(href)).default ?? (await import(href));
const sql = mod.loadWindows();

const adminCs =
  "Driver={ODBC Driver 17 for SQL Server};Server=10.0.28.10;Database=master;Trusted_Connection=Yes;TrustServerCertificate=Yes;";

const pool = await new sql.ConnectionPool({
  connectionString: adminCs,
  connectionTimeout: 15000,
}).connect();

const passLit = PASSWORD.replace(/'/g, "''");

await pool.request().query(`
IF NOT EXISTS (SELECT 1 FROM sys.server_principals WHERE name = N'${LOGIN}')
BEGIN
  CREATE LOGIN [${LOGIN}] WITH PASSWORD = N'${passLit}', CHECK_POLICY = OFF;
END
ELSE
BEGIN
  ALTER LOGIN [${LOGIN}] WITH PASSWORD = N'${passLit}', CHECK_POLICY = OFF;
  ALTER LOGIN [${LOGIN}] ENABLE;
END
`);

for (const db of ["PayDiskPanel", "DB_Mostamary"]) {
  await pool.request().query(`
USE [${db}];
IF NOT EXISTS (SELECT 1 FROM sys.database_principals WHERE name = N'${LOGIN}')
  CREATE USER [${LOGIN}] FOR LOGIN [${LOGIN}];
IF IS_ROLEMEMBER(N'db_owner', N'${LOGIN}') = 0
  ALTER ROLE db_owner ADD MEMBER [${LOGIN}];
`);
  console.log("db_owner on", db);
}

await pool.close();

// Verify SQL auth connect
const appCs = `Driver={ODBC Driver 17 for SQL Server};Server=10.0.28.10;Database=PayDiskPanel;Uid=${LOGIN};Pwd=${PASSWORD};TrustServerCertificate=Yes;`;
const app = await new sql.ConnectionPool({
  connectionString: appCs,
  connectionTimeout: 15000,
}).connect();
const v = await app.request().query("SELECT SUSER_SNAME() AS u, DB_NAME() AS db");
console.log("sql-auth verify", v.recordset);
await app.close();

// Patch .env.local APP connection (keep other lines)
const envPath = ".env.local";
let env = readFileSync(envPath, "utf8");
const line = `PAYDISK_APP_SQL_CONNECTION=Driver={ODBC Driver 17 for SQL Server};Server=10.0.28.10;Database=PayDiskPanel;Uid=${LOGIN};Pwd=${PASSWORD};TrustServerCertificate=Yes;`;
if (/^PAYDISK_APP_SQL_CONNECTION=/m.test(env)) {
  env = env.replace(/^PAYDISK_APP_SQL_CONNECTION=.*$/m, line);
} else {
  env = env.trimEnd() + "\n" + line + "\n";
}
if (!/^PAYDISK_APP_SQL_USER=/m.test(env)) {
  env += `PAYDISK_APP_SQL_USER=${LOGIN}\n`;
} else {
  env = env.replace(/^PAYDISK_APP_SQL_USER=.*$/m, `PAYDISK_APP_SQL_USER=${LOGIN}`);
}
writeFileSync(envPath, env);
console.log("updated .env.local PAYDISK_APP_SQL_CONNECTION (SQL auth)");
console.log("login", LOGIN);
