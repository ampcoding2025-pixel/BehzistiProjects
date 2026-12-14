import { readFileSync } from "fs";
import { join } from "path";
import { createRequire } from "module";

try {
  for (const line of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
    const m = line.match(/^([^#=]+)=(.*)$/);
    if (!m) continue;
    process.env[m[1].trim()] ??= m[2].trim().replace(/^["']|["']$/g, "");
  }
} catch {
  /* ignore */
}

const require = createRequire(join(process.cwd(), "package.json"));
const sql = require("mssql/msnodesqlv8");

const UID = "setad0070493774";
const variants = [
  UID,
  UID.replace(/^setad/i, "set"),
  UID.replace(/^setad/i, ""),
  "0070493774",
];

async function open(label, cs) {
  console.log("\n====", label, "====");
  const pool = await new sql.ConnectionPool({
    connectionString: cs,
    connectionTimeout: 20000,
    requestTimeout: 90000,
  }).connect();
  return pool;
}

async function probeHq(pool) {
  const users = await pool.request().query(`
    SELECT ID, UserID
    FROM dbo.[User] WITH (NOLOCK)
    WHERE LOWER(LTRIM(RTRIM(UserID))) IN (${variants.map((v) => `N'${v.toLowerCase()}'`).join(",")})
       OR LOWER(LTRIM(RTRIM(UserID))) LIKE N'%0070493774%'
  `);
  console.log("HQ User rows", users.recordset);

  const ids = users.recordset.map((r) => Number(r.ID)).filter(Boolean);
  if (!ids.length) {
    console.log("No HQ user match");
  } else {
    const tx = await pool.request().query(`
      SELECT TOP 20
        t.Id, t.Title, t.Ky, t.Year, t.RegistrationDate, t.UserRegistrarId,
        t.AcceptorUserId, t.AcceptanceDateTime,
        ru.UserID AS Registrar
      FROM dbo.PayedTransaction t WITH (NOLOCK)
      LEFT JOIN dbo.[User] ru WITH (NOLOCK) ON ru.ID = t.UserRegistrarId
      WHERE t.UserRegistrarId IN (${ids.join(",")})
      ORDER BY t.Id DESC
    `);
    console.log("Txns by UserRegistrarId", JSON.stringify(tx.recordset, null, 2));

    const drafts = await pool.request().query(`
      SELECT TOP 10 Id, Title, Ky, Year, UserRegistrarId, RegistrationDate
      FROM dbo.PayedTransaction WITH (NOLOCK)
      WHERE UserRegistrarId IN (${ids.join(",")})
        AND Ky IS NULL
      ORDER BY Id DESC
    `);
    console.log("Draft Ky=NULL", drafts.recordset);
  }

  const recent = await pool.request().query(`
    SELECT TOP 15 Id, Title, Ky, Year, UserRegistrarId, RegistrationDate
    FROM dbo.PayedTransaction WITH (NOLOCK)
    WHERE Title LIKE N'%پرستار%' OR Title LIKE N'%نخاع%' OR Description LIKE N'%پرستار%'
    ORDER BY Id DESC
  `);
  console.log("Recent nursing-ish", recent.recordset);
}

async function probeApp(pool) {
  const panel = await pool.request().query(`
    SELECT TOP 10 Username, DisplayName, HqUserId, IsEnabled, CanCreate, CanApprove, Role
    FROM dbo.PanelUser WITH (NOLOCK)
    WHERE LOWER(LTRIM(RTRIM(Username))) LIKE N'%0070493774%'
       OR LOWER(LTRIM(RTRIM(ISNULL(HqUserId,N'')))) LIKE N'%0070493774%'
  `);
  console.log("PanelUser", panel.recordset);

  const grants = await pool.request().query(`
    SELECT Username, Family, TypeId, Label
    FROM dbo.PanelUserTypeGrant WITH (NOLOCK)
    WHERE LOWER(LTRIM(RTRIM(Username))) LIKE N'%0070493774%'
  `);
  console.log("TypeGrants", grants.recordset);

  try {
    const settings = await pool.request().query(`
      SELECT TOP 20 *
      FROM dbo.PanelSetting WITH (NOLOCK)
    `);
    console.log("PanelSetting", settings.recordset);
  } catch (e) {
    console.log("PanelSetting skip", e.message);
  }
}

const hqCs =
  "Driver={ODBC Driver 18 for SQL Server};Server=10.0.28.10;Database=DB_Mostamary;Trusted_Connection=Yes;Encrypt=yes;TrustServerCertificate=yes;";

const appServer =
  process.env.PAYDISK_APP_DB_SERVER || process.env.APP_DB_SERVER || "10.0.28.10";
const appDb =
  process.env.PAYDISK_APP_DB_NAME || process.env.APP_DB_NAME || "PayDiskPanel";
const appUser = process.env.PAYDISK_APP_DB_USER || process.env.APP_DB_USER || "";
const appPwd = process.env.PAYDISK_APP_DB_PWD || process.env.APP_DB_PWD || "";
const appCs = appUser
  ? `Driver={ODBC Driver 18 for SQL Server};Server=${appServer};Database=${appDb};Uid=${appUser};Pwd=${appPwd};Encrypt=yes;TrustServerCertificate=yes;`
  : `Driver={ODBC Driver 18 for SQL Server};Server=${appServer};Database=${appDb};Trusted_Connection=Yes;Encrypt=yes;TrustServerCertificate=yes;`;

console.log("app target", appServer, appDb, appUser ? "sql-auth" : "trusted");

try {
  const hq = await open("HQ 155 DB_Mostamary", hqCs);
  await probeHq(hq);
  await hq.close();
} catch (e) {
  console.error("HQ fail", e.message || e);
}

try {
  const app = await open("App DB " + appDb, appCs);
  await probeApp(app);
  await app.close();
} catch (e) {
  console.error("App fail", e.message || e);
}
