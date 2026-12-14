/**
 * 1) Fix App DB SQL login password (no # — .env cuts at #)
 * 2) Grant farajolah-tehran mostamari Mst_PARASTARI in PayDiskPanel App DB
 * Uses Windows auth as the elevating user (m.alipor).
 */
import { randomBytes } from "crypto";
import { readFileSync, writeFileSync } from "fs";
import { join } from "path";
import { pathToFileURL } from "url";

const USER = "farajolah-tehran";
const TYPE_ID = "mst-hagh-spinal";
const TYPE_LABEL = "حق پرستاری ضایعه نخاعی · Ky=Mst_PARASTARI";
const LOGIN = "PayDiskApp";
const PASSWORD = `PdApp${randomBytes(6).toString("hex")}Xx1`;

const href = pathToFileURL(join(process.cwd(), "src/lib/db/sql-drivers.cjs")).href;
const mod = (await import(href)).default ?? (await import(href));
const sql = mod.loadWindows();

const adminCs =
  "Driver={ODBC Driver 17 for SQL Server};Server=10.0.28.10;Database=master;Trusted_Connection=Yes;TrustServerCertificate=Yes;";

console.log("[1] admin connect…");
const admin = await new sql.ConnectionPool({
  connectionString: adminCs,
  connectionTimeout: 15000,
}).connect();

const passLit = PASSWORD.replace(/'/g, "''");
await admin.request().query(`
IF NOT EXISTS (SELECT 1 FROM sys.server_principals WHERE name = N'${LOGIN}')
  CREATE LOGIN [${LOGIN}] WITH PASSWORD = N'${passLit}', CHECK_POLICY = OFF;
ELSE
BEGIN
  ALTER LOGIN [${LOGIN}] WITH PASSWORD = N'${passLit}', CHECK_POLICY = OFF;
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
console.log("[1] PayDiskApp password reset (no # char)");

console.log("[2] grant", USER, TYPE_ID);
await admin.request().query(`USE [PayDiskPanel];`);

// ensure PanelUser
await admin.request().query(`
USE [PayDiskPanel];
IF NOT EXISTS (SELECT 1 FROM dbo.PanelUser WHERE Username = N'${USER}')
BEGIN
  INSERT INTO dbo.PanelUser (
    Username, DisplayName, Role, AuthMode, HqUserId,
    LocalBypass, IsEnabled, CanCreate, CanApprove
  ) VALUES (
    N'${USER}', N'${USER}', N'operator', N'hq_db', N'${USER}',
    0, 1, 1, 1
  );
END
ELSE
BEGIN
  UPDATE dbo.PanelUser
  SET IsEnabled = 1, CanCreate = 1, CanApprove = 1, UpdatedAt = SYSUTCDATETIME()
  WHERE Username = N'${USER}';
END

IF COL_LENGTH(N'dbo.PanelUser', N'AccessStatus') IS NOT NULL
  UPDATE dbo.PanelUser SET AccessStatus = N'approved' WHERE Username = N'${USER}';

DELETE FROM dbo.PanelUserTypeGrant
WHERE Username = N'${USER}' AND Family = N'mostamari' AND TypeId = N'${TYPE_ID}';

INSERT INTO dbo.PanelUserTypeGrant (Username, Family, TypeId, Label)
VALUES (N'${USER}', N'mostamari', N'${TYPE_ID}', N'${TYPE_LABEL.replace(/'/g, "''")}');

MERGE dbo.AppSetting AS t
USING (SELECT N'access.enforced' AS [Key]) AS s ON t.[Key] = s.[Key]
WHEN MATCHED THEN UPDATE SET ValueJson = N'true', UpdatedAt = SYSUTCDATETIME(), UpdatedBy = N'grant-script'
WHEN NOT MATCHED THEN INSERT ([Key], ValueJson, UpdatedBy) VALUES (N'access.enforced', N'true', N'grant-script');
`);

const verify = await admin.request().query(`
USE [PayDiskPanel];
SELECT u.Username, u.Role, u.IsEnabled, u.CanCreate, u.CanApprove,
       g.Family, g.TypeId, g.Label
FROM dbo.PanelUser u
LEFT JOIN dbo.PanelUserTypeGrant g ON g.Username = u.Username
WHERE u.Username = N'${USER}';
`);
console.log("[2] verify", JSON.stringify(verify.recordset, null, 2));
await admin.close();

console.log("[3] verify SQL-auth connect");
const appCs = `Driver={ODBC Driver 17 for SQL Server};Server=10.0.28.10;Database=PayDiskPanel;Uid=${LOGIN};Pwd=${PASSWORD};TrustServerCertificate=Yes;`;
const app = await new sql.ConnectionPool({
  connectionString: appCs,
  connectionTimeout: 15000,
}).connect();
const v = await app.request().query("SELECT SUSER_SNAME() AS u, DB_NAME() AS db");
console.log("[3]", v.recordset);
await app.close();

// Update .env.local — quote value so nothing truncates
let env = readFileSync(".env.local", "utf8");
const line = `PAYDISK_APP_SQL_CONNECTION="Driver={ODBC Driver 17 for SQL Server};Server=10.0.28.10;Database=PayDiskPanel;Uid=${LOGIN};Pwd=${PASSWORD};TrustServerCertificate=Yes;"`;
if (/^PAYDISK_APP_SQL_CONNECTION=/m.test(env)) {
  env = env.replace(/^PAYDISK_APP_SQL_CONNECTION=.*$/m, line);
} else {
  env += `\n${line}\n`;
}
writeFileSync(".env.local", env);
console.log("[4] .env.local updated (quoted connection string)");
console.log("DONE");
