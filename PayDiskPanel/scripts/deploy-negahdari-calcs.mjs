/**
 * Safe deploy: CREATE OR ALTER only the six NegahdariFarzandan procs.
 * Default target = lab (10.0.28.10 / DB_Mostamary).
 * Usage:
 *   node scripts/deploy-negahdari-calcs.mjs
 *   node scripts/deploy-negahdari-calcs.mjs --prod   (10.1.0.155 via .env SQL auth)
 */
import fs from "fs";
import path from "path";
import { createRequire } from "module";
import { fileURLToPath } from "url";
import { loadEnvLocal } from "./_load-env-local.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(process.cwd(), "package.json"));
const env = loadEnvLocal(import.meta.url);
const sql = require("mssql/msnodesqlv8");
const prod = process.argv.includes("--prod");

const sqlPath = path.join(
  __dirname,
  "..",
  "docs",
  "_sp_investigate",
  "all-calcs",
  "CalculateNegahdariFarzandan_LAB.sql",
);
const raw = fs.readFileSync(sqlPath, "utf8");
const batches = raw
  .split(/^\s*GO\s*$/gim)
  .map((b) => b.trim())
  .filter((b) => {
    if (!b.length) return false;
    if (/^USE\s+/i.test(b)) return false;
    // Skip comment-only batches
    const code = b.replace(/\/\*[\s\S]*?\*\//g, "").replace(/--.*$/gm, "").trim();
    return code.length > 0;
  });

let cs;
if (prod) {
  const host = env.PAYDISK_SQL_HOST || "10.1.0.155";
  const db = env.PAYDISK_SQL_PROD_DATABASE || "DB_Mostamary";
  const user = env.PAYDISK_SQL_WRITE_USER || env.PAYDISK_SQL_USER || "";
  const pass =
    env.PAYDISK_SQL_WRITE_PASSWORD ||
    env.PAYDISK_SQL_PASSWORD ||
    (env.PAYDISK_SQL_WRITE_PASSWORD_B64
      ? Buffer.from(env.PAYDISK_SQL_WRITE_PASSWORD_B64, "base64").toString("utf8")
      : env.PAYDISK_SQL_PASSWORD_B64
        ? Buffer.from(env.PAYDISK_SQL_PASSWORD_B64, "base64").toString("utf8")
        : "");
  if (!user || !pass) {
    console.error("Prod deploy needs PAYDISK_SQL_WRITE_USER/PASSWORD");
    process.exit(1);
  }
  cs = `Driver={ODBC Driver 18 for SQL Server};Server=${host};Database=${db};Uid=${user};Pwd=${pass};Encrypt=yes;TrustServerCertificate=yes;`;
  console.log("TARGET prod", host, db);
} else {
  const host = env.PAYDISK_TEST_SQL_HOST || "10.0.28.10";
  const db = env.PAYDISK_TEST_SQL_DATABASE || "DB_Mostamary";
  cs = `Driver={ODBC Driver 18 for SQL Server};Server=${host};Database=${db};Trusted_Connection=Yes;Encrypt=yes;TrustServerCertificate=yes;`;
  console.log("TARGET lab", host, db);
}

const pool = await new sql.ConnectionPool({
  connectionString: cs,
  connectionTimeout: 30000,
  requestTimeout: 120000,
}).connect();

try {
  const meta = await pool.request().query(`SELECT @@SERVERNAME AS srv, DB_NAME() AS db`);
  console.log("Connected", meta.recordset[0]);
  let i = 0;
  for (const batch of batches) {
    i += 1;
    console.log(`Batch ${i}/${batches.length}`, batch.slice(0, 50).replace(/\s+/g, " "));
    const req = pool.request();
    req.timeout = 120000;
    await req.batch(batch);
  }
  const check = await pool.request().query(`
    SELECT name FROM sys.procedures WITH (NOLOCK)
    WHERE name LIKE N'CalculateNegahdari%'
    ORDER BY name
  `);
  console.log(
    "OK procs",
    check.recordset.map((r) => r.name),
  );
} finally {
  await pool.close();
}
