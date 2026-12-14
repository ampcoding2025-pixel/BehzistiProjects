import { createRequire } from "module";
import { join } from "path";
import { readFileSync } from "fs";

try {
  for (const line of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
    const m = line.match(/^([^#=]+)=(.*)$/);
    if (!m) continue;
    process.env[m[1].trim()] ??= m[2].trim().replace(/^["']|["']$/g, "");
  }
} catch {
  /* ignore */
}

function b64(v) {
  try {
    return Buffer.from(String(v || ""), "base64").toString("utf8");
  } catch {
    return "";
  }
}

const require = createRequire(join(process.cwd(), "package.json"));
const sql = require("mssql");

const pwd =
  (process.env.PAYDISK_SQL_PASSWORD || "").trim() ||
  b64(process.env.PAYDISK_SQL_PASSWORD_B64);

const pool = await new sql.ConnectionPool({
  server: process.env.PAYDISK_SQL_HOST || "10.1.0.155",
  database: process.env.PAYDISK_SQL_PROD_DATABASE || "DB_Mostamary",
  user: process.env.PAYDISK_SQL_USER || "alipoor2",
  password: pwd,
  options: {
    encrypt: process.env.PAYDISK_SQL_PROD_ENCRYPT === "true",
    trustServerCertificate: true,
  },
  connectionTimeout: 20000,
  requestTimeout: 60000,
}).connect();

// Old ACL filter (broken for drafts)
const old = await pool.request().query(`
  SELECT COUNT(*) AS cnt
  FROM dbo.PayedTransaction t WITH (NOLOCK)
  WHERE t.Ky IN (N'Mst_PARASTARI')
    AND t.Id = 10846
`);
console.log("old Ky-only filter finds 10846?", old.recordset[0]);

// New filter (fixed)
const neu = await pool.request().query(`
  SELECT t.Id, t.Title, t.Ky, ru.UserID
  FROM dbo.PayedTransaction t WITH (NOLOCK)
  LEFT JOIN dbo.[User] ru WITH (NOLOCK) ON ru.ID = t.UserRegistrarId
  WHERE (
      t.Ky IN (N'Mst_PARASTARI')
      OR (
        t.Ky IS NULL
        AND LOWER(LTRIM(RTRIM(ISNULL(ru.UserID, N'')))) = LOWER(N'setad0070493774')
      )
    )
    AND t.Id = 10846
`);
console.log("new draft-owner filter finds 10846?", neu.recordset);

await pool.close();
