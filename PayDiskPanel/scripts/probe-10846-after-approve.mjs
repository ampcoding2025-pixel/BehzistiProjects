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
  server: "10.1.0.155",
  database: "DB_Mostamary",
  user: process.env.PAYDISK_SQL_USER || "alipoor2",
  password: pwd,
  options: {
    encrypt: process.env.PAYDISK_SQL_PROD_ENCRYPT === "true",
    trustServerCertificate: true,
  },
  connectionTimeout: 20000,
  requestTimeout: 60000,
}).connect();

const hdr = await pool.request().query(`
  SELECT Id, Title, Ky, Year, AcceptorUserId, AcceptanceDateTime, Description
  FROM dbo.PayedTransaction WITH (NOLOCK) WHERE Id = 10846
`);
console.log("header", hdr.recordset[0]);

const counts = await pool.request().query(`
  SELECT
    (SELECT COUNT_BIG(*) FROM dbo.PayedContinusPayment WITH (NOLOCK) WHERE TransactionId=10846) AS live,
    (SELECT COUNT_BIG(*) FROM dbo.PayedContinusPayment_Draft WITH (NOLOCK) WHERE TransactionId=10846) AS draft
`);
console.log("counts", counts.recordset[0]);
await pool.close();
