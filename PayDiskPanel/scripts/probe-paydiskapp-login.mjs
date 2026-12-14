import { join } from "path";
import { pathToFileURL } from "url";
import { readFileSync } from "fs";

const envLine = readFileSync(".env.local", "utf8")
  .split(/\r?\n/)
  .find((l) => l.startsWith("PAYDISK_APP_SQL_CONNECTION="));
const cs = (envLine || "").slice("PAYDISK_APP_SQL_CONNECTION=".length).replace(/^"|"$/g, "");
console.log("cs len", cs.length, "hasPwd", /Pwd=/i.test(cs), "preview", cs.replace(/Pwd=[^;]+/i, "Pwd=***"));

const href = pathToFileURL(join(process.cwd(), "src/lib/db/sql-drivers.cjs")).href;
const mod = (await import(href)).default ?? (await import(href));

console.log("1) direct msnodesqlv8 after tedious...");
const ted = mod.loadTedious();
const win = mod.loadWindows();
const t0 = Date.now();
try {
  const pool = await new win.ConnectionPool({
    connectionString: cs,
    connectionTimeout: 8000,
    requestTimeout: 8000,
  }).connect();
  const r = await pool.request().query("SELECT SUSER_SNAME() AS u, DB_NAME() AS db");
  console.log("OK ms", Date.now() - t0, r.recordset);
  await pool.close();
} catch (e) {
  console.log("FAIL ms", Date.now() - t0, e.message);
}
