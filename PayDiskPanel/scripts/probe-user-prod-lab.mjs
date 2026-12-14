import { readFileSync } from "fs";
import { createRequire } from "module";
import { join } from "path";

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
const sql = require("mssql");

const UID = "setad0070493774";

function b64(v) {
  try {
    return Buffer.from(String(v || ""), "base64").toString("utf8");
  } catch {
    return "";
  }
}

async function probe(label, cfg) {
  console.log("\n====", label, "====");
  const pool = await new sql.ConnectionPool({
    ...cfg,
    options: {
      encrypt: true,
      trustServerCertificate: true,
      enableArithAbort: true,
      ...(cfg.options || {}),
    },
    connectionTimeout: 20000,
    requestTimeout: 90000,
  }).connect();

  try {
    const users = await pool.request().query(`
      SELECT ID, UserID FROM dbo.[User] WITH (NOLOCK)
      WHERE LOWER(LTRIM(RTRIM(UserID))) = LOWER(N'${UID}')
         OR LOWER(LTRIM(RTRIM(UserID))) LIKE N'%0070493774%'
    `);
    console.log("User", users.recordset);
    const ids = users.recordset.map((r) => Number(r.ID)).filter(Boolean);
    if (!ids.length) {
      console.log("no user");
      return;
    }
    const tx = await pool.request().query(`
      SELECT TOP 15
        t.Id, t.Title, t.Ky, t.Year, t.UserRegistrarId, t.RegistrationDate,
        t.AcceptorUserId, ru.UserID AS Registrar
      FROM dbo.PayedTransaction t WITH (NOLOCK)
      LEFT JOIN dbo.[User] ru ON ru.ID = t.UserRegistrarId
      WHERE t.UserRegistrarId IN (${ids.join(",")})
      ORDER BY t.Id DESC
    `);
    console.log("her recent txns", JSON.stringify(tx.recordset, null, 2));

    const max = await pool.request().query(`
      SELECT MAX(Id) AS maxId FROM dbo.PayedTransaction WITH (NOLOCK)
    `);
    console.log("max PayedTransaction.Id", max.recordset[0]);

    const nursing = await pool.request().query(`
      SELECT TOP 8 Id, Title, Ky, Year, UserRegistrarId, RegistrationDate
      FROM dbo.PayedTransaction WITH (NOLOCK)
      WHERE Title LIKE N'%پرستار%' OR Ky IN (N'Mst_PARASTARI', N'Mst_F_PRSTRI')
      ORDER BY Id DESC
    `);
    console.log("latest nursing", nursing.recordset);

    const one = await pool.request().query(`
      SELECT Id, Title, Ky, Year, UserRegistrarId, RegistrationDate
      FROM dbo.PayedTransaction WITH (NOLOCK)
      WHERE Id = 10837
    `);
    console.log("txn 10837", one.recordset[0] || null);
  } finally {
    await pool.close();
  }
}

const prodUser = process.env.PAYDISK_SQL_USER || "alipoor2";
const prodPwd =
  (process.env.PAYDISK_SQL_PASSWORD || "").trim() ||
  b64(process.env.PAYDISK_SQL_PASSWORD_B64);
const prodHost = process.env.PAYDISK_SQL_HOST || "10.1.0.155";
const prodDb = process.env.PAYDISK_SQL_PROD_DATABASE || "DB_Mostamary";

console.log("prod creds?", !!prodUser, !!prodPwd, prodHost, prodDb);

if (prodUser && prodPwd) {
  try {
    await probe("PROD " + prodHost, {
      server: prodHost,
      database: prodDb,
      user: prodUser,
      password: prodPwd,
      options: {
        encrypt: process.env.PAYDISK_SQL_PROD_ENCRYPT === "true",
        trustServerCertificate: true,
      },
    });
  } catch (e) {
    console.error("PROD fail", e.message || e);
  }
} else {
  console.log("skip prod — no SQL user/password in env");
}

// Lab via msnodesqlv8
const sqlW = require("mssql/msnodesqlv8");
try {
  console.log("\n==== LAB 10.0.28.10 ====");
  const pool = await new sqlW.ConnectionPool({
    connectionString:
      "Driver={ODBC Driver 18 for SQL Server};Server=10.0.28.10;Database=DB_Mostamary;Trusted_Connection=Yes;Encrypt=yes;TrustServerCertificate=yes;",
    connectionTimeout: 20000,
    requestTimeout: 90000,
  }).connect();
  const users = await pool.request().query(`
    SELECT ID, UserID FROM dbo.[User] WITH (NOLOCK)
    WHERE LOWER(LTRIM(RTRIM(UserID))) = LOWER(N'${UID}')
  `);
  console.log("User", users.recordset);
  const id = users.recordset[0]?.ID;
  if (id) {
    const tx = await pool.request().query(`
      SELECT TOP 8 Id, Title, Ky, Year, UserRegistrarId, RegistrationDate
      FROM dbo.PayedTransaction WITH (NOLOCK)
      WHERE UserRegistrarId = ${Number(id)}
      ORDER BY Id DESC
    `);
    console.log("her recent", tx.recordset);
  }
  const max = await pool.request().query(
    `SELECT MAX(Id) AS maxId FROM dbo.PayedTransaction WITH (NOLOCK)`,
  );
  console.log("max Id", max.recordset[0]);
  await pool.close();
} catch (e) {
  console.error("LAB fail", e.message || e);
}
