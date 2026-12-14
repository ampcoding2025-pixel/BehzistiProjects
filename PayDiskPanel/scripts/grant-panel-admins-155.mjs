/**
 * Grant panel admin for HQ users:
 *  - dbo.[User] on 155 (IsAdministrator / Role / IsEnabled)
 *  - dbo.PanelUser on PayDiskPanel app DB (allowlist role=admin)
 *
 * Usage: node scripts/grant-panel-admins-155.mjs
 */
import { createRequire } from "module";
import { join } from "path";
import { pathToFileURL } from "url";
import { loadEnvLocal } from "./_load-env-local.mjs";

const require = createRequire(process.cwd() + "/package.json");
const env = loadEnvLocal(import.meta.url);
const sqlWin = require("mssql/msnodesqlv8");

const USERS = ["setad1461700787", "setad0065254287"];

function passFromEnv() {
  return (
    env.PAYDISK_SQL_WRITE_PASSWORD ||
    env.PAYDISK_SQL_PASSWORD ||
    (env.PAYDISK_SQL_WRITE_PASSWORD_B64
      ? Buffer.from(env.PAYDISK_SQL_WRITE_PASSWORD_B64, "base64").toString("utf8")
      : env.PAYDISK_SQL_PASSWORD_B64
        ? Buffer.from(env.PAYDISK_SQL_PASSWORD_B64, "base64").toString("utf8")
        : "")
  );
}

async function connect155() {
  const host = env.PAYDISK_SQL_HOST || "10.1.0.155";
  const db = env.PAYDISK_SQL_PROD_DATABASE || "DB_Mostamary";
  const user = env.PAYDISK_SQL_WRITE_USER || env.PAYDISK_SQL_USER || "";
  const pass = passFromEnv();
  if (!user || !pass) throw new Error("Need PAYDISK_SQL_WRITE_USER/PASSWORD for 155");
  const cs = `Driver={ODBC Driver 18 for SQL Server};Server=${host};Database=${db};Uid=${user};Pwd=${pass};Encrypt=yes;TrustServerCertificate=yes;`;
  console.log("155 connect as", user, host, db);
  return new sqlWin.ConnectionPool({
    connectionString: cs,
    connectionTimeout: 20000,
    requestTimeout: 60000,
  }).connect();
}

async function connectAppDb() {
  const href = pathToFileURL(join(process.cwd(), "src/lib/db/sql-drivers.cjs")).href;
  const mod = (await import(href)).default ?? (await import(href));
  const sql = mod.loadWindows();
  const host = env.PAYDISK_APP_SQL_HOST || "10.0.28.10";
  const db = env.PAYDISK_APP_SQL_DATABASE || "PayDiskPanel";
  const cs =
    env.PAYDISK_APP_SQL_CONNECTION ||
    `Driver={ODBC Driver 17 for SQL Server};Server=${host};Database=${db};Trusted_Connection=Yes;TrustServerCertificate=Yes;`;
  console.log("AppDB connect", host, db);
  return new sql.ConnectionPool({
    connectionString: cs,
    connectionTimeout: 20000,
    requestTimeout: 60000,
  }).connect();
}

function variants(uid) {
  const u = uid.trim();
  const out = new Set([u, u.toLowerCase()]);
  if (/^setad/i.test(u)) {
    out.add(u.replace(/^setad/i, "set"));
    out.add(u.replace(/^setad/i, ""));
  }
  return [...out];
}

async function grantOn155(pool, uid) {
  const ids = variants(uid);
  const list = ids.map((x) => `N'${x.replace(/'/g, "''")}'`).join(",");
  const found = await pool.request().query(`
    SELECT ID, UserID, Role,
           CAST(IsAdministrator AS int) AS IsAdmin,
           CAST(IsEnabled AS int) AS IsEnabled,
           CenterID
    FROM dbo.[User] WITH (NOLOCK)
    WHERE LOWER(LTRIM(RTRIM(UserID))) IN (${ids.map((x) => `N'${x.toLowerCase().replace(/'/g, "''")}'`).join(",")})
    ORDER BY ID
  `);
  if (!found.recordset.length) {
    console.log("155 MISSING", uid, "tried", ids);
    return { uid, ok: false, reason: "not_in_dbo_User" };
  }
  const row = found.recordset[0];
  const actual = String(row.UserID);
  await pool.request().query(`
    UPDATE dbo.[User]
    SET Role = N'Admin',
        IsAdministrator = 1,
        IsEnabled = 1,
        PasswordErrorCount = 0
    WHERE ID = ${Number(row.ID)}
  `);
  const verify = await pool.request().query(`
    SELECT ID, UserID, Role,
           CAST(IsAdministrator AS int) AS IsAdmin,
           CAST(IsEnabled AS int) AS IsEnabled
    FROM dbo.[User] WITH (NOLOCK)
    WHERE ID = ${Number(row.ID)}
  `);
  console.log("155 updated", verify.recordset[0]);
  return { uid, ok: true, actualUserId: actual, before: row, after: verify.recordset[0] };
}

async function grantOnPanel(pool, uid, displayName) {
  const username = uid.trim().toLowerCase();
  await pool.request().query(`
IF NOT EXISTS (SELECT 1 FROM dbo.PanelUser WHERE LOWER(Username) = LOWER(N'${username.replace(/'/g, "''")}'))
BEGIN
  INSERT INTO dbo.PanelUser (
    Username, DisplayName, Role, AuthMode, HqUserId,
    LocalBypass, IsEnabled, CanCreate, CanApprove
  ) VALUES (
    N'${username.replace(/'/g, "''")}',
    N'${(displayName || username).replace(/'/g, "''")}',
    N'admin', N'hq_db', N'${username.replace(/'/g, "''")}',
    0, 1, 1, 1
  );
END
ELSE
BEGIN
  UPDATE dbo.PanelUser
  SET Role = N'admin',
      AuthMode = N'hq_db',
      HqUserId = N'${username.replace(/'/g, "''")}',
      LocalBypass = 0,
      IsEnabled = 1,
      CanCreate = 1,
      CanApprove = 1,
      UpdatedAt = SYSUTCDATETIME()
  WHERE LOWER(Username) = LOWER(N'${username.replace(/'/g, "''")}');
END

IF COL_LENGTH(N'dbo.PanelUser', N'AccessStatus') IS NOT NULL
  UPDATE dbo.PanelUser
  SET AccessStatus = N'approved'
  WHERE LOWER(Username) = LOWER(N'${username.replace(/'/g, "''")}');
`);

  const v = await pool.request().query(`
    SELECT Username, DisplayName, Role, AuthMode, HqUserId,
           CAST(IsEnabled AS int) AS IsEnabled,
           CAST(CanCreate AS int) AS CanCreate,
           CAST(CanApprove AS int) AS CanApprove
    FROM dbo.PanelUser WITH (NOLOCK)
    WHERE LOWER(Username) = LOWER(N'${username.replace(/'/g, "''")}')
  `);
  console.log("PanelUser", v.recordset[0]);
  return v.recordset[0];
}

const prod = await connect155();
const app = await connectAppDb();
try {
  for (const uid of USERS) {
    console.log("\n====", uid, "====");
    const r155 = await grantOn155(prod, uid);
    if (!r155.ok) {
      console.error("Skip PanelUser — missing on 155:", uid);
      continue;
    }
    await grantOnPanel(app, r155.actualUserId || uid, r155.actualUserId || uid);
  }
} finally {
  await prod.close();
  await app.close();
}
console.log("\ndone");
