/** Grant farajolah-tehran Mst_PARASTARI via Windows auth (no .env writes). */
import { join } from "path";
import { pathToFileURL } from "url";

const USER = "farajolah-tehran";
const TYPE_ID = "mst-hagh-spinal";
const TYPE_LABEL = "حق پرستاری ضایعه نخاعی · Ky=Mst_PARASTARI";

const href = pathToFileURL(join(process.cwd(), "src/lib/db/sql-drivers.cjs")).href;
const mod = (await import(href)).default ?? (await import(href));
const sql = mod.loadWindows();

const cs =
  "Driver={ODBC Driver 17 for SQL Server};Server=10.0.28.10;Database=PayDiskPanel;Trusted_Connection=Yes;TrustServerCertificate=Yes;";

const pool = await new sql.ConnectionPool({
  connectionString: cs,
  connectionTimeout: 15000,
}).connect();

await pool.request().query(`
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

IF OBJECT_ID(N'dbo.AppSetting', N'U') IS NOT NULL
BEGIN
  MERGE dbo.AppSetting AS t
  USING (SELECT N'access.enforced' AS [Key]) AS s ON t.[Key] = s.[Key]
  WHEN MATCHED THEN UPDATE SET ValueJson = N'true', UpdatedAt = SYSUTCDATETIME(), UpdatedBy = N'grant-script'
  WHEN NOT MATCHED THEN INSERT ([Key], ValueJson, UpdatedBy)
    VALUES (N'access.enforced', N'true', N'grant-script');
END
`);

const v = await pool.request().query(`
SELECT u.Username, u.IsEnabled, u.CanCreate, g.Family, g.TypeId, g.Label
FROM dbo.PanelUser u
LEFT JOIN dbo.PanelUserTypeGrant g ON g.Username = u.Username
WHERE u.Username = N'${USER}'
`);
console.log(JSON.stringify(v.recordset, null, 2));
await pool.close();
console.log("granted ok");
