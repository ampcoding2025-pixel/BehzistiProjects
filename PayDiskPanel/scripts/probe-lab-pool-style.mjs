/** Mimic pool.ts ConnectionPool options that Next uses for lab. */
import { readFileSync } from "fs";
import { join } from "path";
import { pathToFileURL } from "url";

try {
  for (const line of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
    const m = line.match(/^([^#=]+)=(.*)$/);
    if (!m) continue;
    process.env[m[1].trim()] ??= m[2].trim().replace(/^["']|["']$/g, "");
  }
} catch {
  /* ignore */
}

const href = pathToFileURL(join(process.cwd(), "src/lib/db/sql-drivers.cjs")).href;
const mod = (await import(href)).default ?? (await import(href));
const sql = mod.loadWindows();

const cs =
  process.env.PAYDISK_TEST_SQL_CONNECTION ||
  "Driver={ODBC Driver 17 for SQL Server};Server=10.0.28.10;Database=DB_Mostamary;Trusted_Connection=Yes;TrustServerCertificate=Yes;LoginTimeout=10;";

console.log("using:", cs);

async function tryConnect(label, opts) {
  try {
    const pool = new sql.ConnectionPool(opts);
    await pool.connect();
    const r = await pool.request().query("SELECT 1 AS ok");
    console.log(label, "OK", r.recordset);
    await pool.close();
  } catch (e) {
    console.log(label, "FAIL", e.message);
  }
}

await tryConnect("plain-cs", { connectionString: cs });
await tryConnect("pool-style", {
  connectionString: cs,
  connectionTimeout: 15000,
  requestTimeout: 600000,
  pool: { max: 10, min: 0, idleTimeoutMillis: 60000 },
});
await tryConnect("with-encrypt-option", {
  connectionString: cs,
  connectionTimeout: 15000,
  options: { encrypt: true, trustServerCertificate: true },
});
await tryConnect("server-split-bad", {
  connectionString: cs,
  server: "10.0.28.10",
  database: "DB_Mostamary",
  options: { encrypt: false },
});
