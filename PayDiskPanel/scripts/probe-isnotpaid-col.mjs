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
  connectionTimeout: 15000,
  requestTimeout: 30000,
}).connect();

const r = await pool.request().query(`
  SELECT
    COL_LENGTH(N'dbo.PayedContinusPayment', N'IsNotPaid') AS live_IsNotPaid,
    COL_LENGTH(N'dbo.PayedContinusPayment_Draft', N'IsNotPaid') AS draft_IsNotPaid,
    COL_LENGTH(N'dbo.PayedContinusPayment', N'NotPaidReason') AS live_reason,
    COL_LENGTH(N'dbo.PayedContinusPayment_Draft', N'NotPaidReason') AS draft_reason
`);
console.log(r.recordset[0]);
await pool.close();
