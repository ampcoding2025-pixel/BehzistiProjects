/**
 * Clear live + draft pay rows for txn 859, 860, 861; keep headers; null Key2/Key3.
 */
import { loadEnvLocal } from "./_load-env-local.mjs";
import { pathToFileURL } from "url";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const env = loadEnvLocal(import.meta.url);
for (const [k, v] of Object.entries(env)) {
  if (process.env[k] == null) process.env[k] = v;
}

function pwd(b64Key, plainKey) {
  const b64 = (process.env[b64Key] || "").trim();
  if (b64) return Buffer.from(b64, "base64").toString("utf8");
  return (process.env[plainKey] || "").trim();
}

const root = dirname(fileURLToPath(import.meta.url));
const href = pathToFileURL(join(root, "../src/lib/db/sql-drivers.cjs")).href;
const drivers = await import(href);
const sqlMod = (drivers.default || drivers).loadTedious();

const host = process.env.PAYDISK_SQL_HOST || "10.1.0.155";
const database = process.env.PAYDISK_SQL_PROD_DATABASE || "DB_Mostamary";
const user = process.env.PAYDISK_SQL_WRITE_USER || process.env.PAYDISK_SQL_USER;
const password =
  pwd("PAYDISK_SQL_WRITE_PASSWORD_B64", "PAYDISK_SQL_WRITE_PASSWORD") ||
  pwd("PAYDISK_SQL_PASSWORD_B64", "PAYDISK_SQL_PASSWORD");
const encrypt = String(process.env.PAYDISK_SQL_PROD_ENCRYPT || "false") === "true";

const ids = [859, 860, 861];

const pool = await new sqlMod.ConnectionPool({
  server: host,
  database,
  user,
  password,
  options: { encrypt, trustServerCertificate: true, enableArithAbort: true },
  connectionTimeout: 20000,
  requestTimeout: 180000,
}).connect();

console.log("connected", host, database, user);

async function status(id) {
  const h = await pool
    .request()
    .input("id", sqlMod.Int, id)
    .query(`
      SELECT Id, LEFT(ISNULL(Description,N''),40) AS Description, Key2, Key3
      FROM dbo.MakeOverTransactions WITH (NOLOCK) WHERE Id=@id
    `);
  const live = await pool
    .request()
    .input("id", sqlMod.Int, id)
    .query(`
      SELECT COUNT_BIG(*) AS c FROM dbo.PayedMakeOvers WITH (NOLOCK)
      WHERE TransactionId=@id
    `);
  let draftC = 0;
  try {
    const d = await pool
      .request()
      .input("id", sqlMod.Int, id)
      .query(`
        SELECT COUNT_BIG(*) AS c FROM dbo.PayedMakeOvers_Draft WITH (NOLOCK)
        WHERE TransactionId=@id
      `);
    draftC = Number(d.recordset[0]?.c || 0);
  } catch {
    draftC = -1;
  }
  return {
    header: h.recordset[0] || null,
    live: Number(live.recordset[0]?.c || 0),
    draft: draftC,
  };
}

for (const id of ids) console.log("BEFORE", id, await status(id));

for (const id of ids) {
  console.log("clearing", id);
  try {
    const d = await pool
      .request()
      .input("id", sqlMod.Int, id)
      .query(`
        DELETE FROM dbo.PayedMakeOvers_Draft WHERE TransactionId=@id;
        SELECT @@ROWCOUNT AS n;
      `);
    console.log("  draft deleted", d.recordset[0]?.n);
  } catch (e) {
    console.log("  draft:", e.message);
  }
  const live = await pool
    .request()
    .input("id", sqlMod.Int, id)
    .query(`
      DELETE FROM dbo.PayedMakeOvers WHERE TransactionId=@id;
      SELECT @@ROWCOUNT AS n;
    `);
  console.log("  live deleted", live.recordset[0]?.n);
  await pool
    .request()
    .input("id", sqlMod.Int, id)
    .query(`
      UPDATE dbo.MakeOverTransactions
      SET Key2 = NULL, Key3 = NULL
      WHERE Id = @id
    `);
  console.log("  Key2/Key3 cleared");
}

for (const id of ids) console.log("AFTER", id, await status(id));

await pool.close();
console.log("done — headers kept; ready to recalculate draft");
