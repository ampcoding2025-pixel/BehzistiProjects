/** Probe App DB ODBC without loading .env.local secrets file into process dump. */
import { join } from "path";
import { pathToFileURL } from "url";
import { readFileSync } from "fs";

const env = {};
for (const line of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
  const m = line.match(/^([^#=]+)=(.*)$/);
  if (!m) continue;
  env[m[1].trim()] = m[2].trim().replace(/^["']|["']$/g, "");
}

const href = pathToFileURL(join(process.cwd(), "src/lib/db/sql-drivers.cjs")).href;
const mod = (await import(href)).default ?? (await import(href));
const sql = mod.loadWindows();

function sanitize(cs) {
  return cs
    .replace(/;?\s*Encrypt\s*=\s*(true|false)\s*/gi, ";")
    .replace(/;?\s*trustedConnection\s*=\s*[^;]*/gi, ";")
    .replace(/;;+/g, ";")
    .replace(/^;|;$/g, "");
}

const driver = env.PAYDISK_TEST_SQL_ODBC_DRIVER || "ODBC Driver 17 for SQL Server";
const host = env.PAYDISK_APP_SQL_HOST || env.PAYDISK_TEST_SQL_HOST || "10.0.28.10";
const db = env.PAYDISK_APP_SQL_DATABASE || "PayDiskPanel";

const candidates = [];
if (env.PAYDISK_APP_SQL_CONNECTION) {
  candidates.push(["APP_SQL_CONNECTION raw", env.PAYDISK_APP_SQL_CONNECTION]);
  candidates.push(["APP_SQL_CONNECTION sanitized", sanitize(env.PAYDISK_APP_SQL_CONNECTION)]);
}
if (env.PAYDISK_TEST_SQL_CONNECTION) {
  const swapped = env.PAYDISK_TEST_SQL_CONNECTION.replace(
    /Database=[^;]+/i,
    `Database=${db}`,
  );
  candidates.push(["TEST swapped", swapped]);
  candidates.push(["TEST swapped sanitized", sanitize(swapped)]);
}
candidates.push([
  "minimal 17",
  `Driver={ODBC Driver 17 for SQL Server};Server=${host};Database=${db};Trusted_Connection=Yes;LoginTimeout=15;`,
]);
candidates.push([
  "17 + TrustServerCertificate",
  `Driver={ODBC Driver 17 for SQL Server};Server=${host};Database=${db};Trusted_Connection=Yes;TrustServerCertificate=Yes;LoginTimeout=15;`,
]);
candidates.push([
  "18 encrypt yes trust",
  `Driver={ODBC Driver 18 for SQL Server};Server=${host};Database=${db};Trusted_Connection=Yes;Encrypt=yes;TrustServerCertificate=yes;LoginTimeout=15;`,
]);
candidates.push([
  "18 minimal",
  `Driver={ODBC Driver 18 for SQL Server};Server=${host};Database=${db};Trusted_Connection=Yes;TrustServerCertificate=yes;LoginTimeout=15;`,
]);

for (const [label, cs] of candidates) {
  try {
    const pool = await new sql.ConnectionPool({
      connectionString: cs,
      connectionTimeout: 10000,
      requestTimeout: 15000,
      pool: { max: 1, min: 0 },
    }).connect();
    const r = await pool.request().query("SELECT DB_NAME() AS db");
    console.log("OK ", label, "->", r.recordset[0]?.db);
    await pool.close();
  } catch (e) {
    console.log("FAIL", label, "->", e.message);
    console.log("   ", cs);
  }
}
