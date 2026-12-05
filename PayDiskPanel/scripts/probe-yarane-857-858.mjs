/**
 * Inspect + optionally cancel Yarane txn 858 (draft/live cleanup).
 * Usage: node scripts/probe-yarane-857-858.mjs [--cancel-858]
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
const sqlMod = (drivers.default || drivers).loadTedious
  ? (drivers.default || drivers).loadTedious()
  : (drivers.default || drivers).loadWindows();

const host = process.env.PAYDISK_SQL_HOST || "10.1.0.155";
const database = process.env.PAYDISK_SQL_PROD_DATABASE || "DB_Mostamary";
const user = process.env.PAYDISK_SQL_WRITE_USER || process.env.PAYDISK_SQL_USER;
const password =
  pwd("PAYDISK_SQL_WRITE_PASSWORD_B64", "PAYDISK_SQL_WRITE_PASSWORD") ||
  pwd("PAYDISK_SQL_PASSWORD_B64", "PAYDISK_SQL_PASSWORD");
const encrypt = String(process.env.PAYDISK_SQL_PROD_ENCRYPT || "false") === "true";

console.log("connecting", { host, database, user, encrypt });

const pool = await new sqlMod.ConnectionPool({
  server: host,
  database,
  user,
  password,
  options: {
    encrypt,
    trustServerCertificate: true,
    enableArithAbort: true,
  },
  connectionTimeout: 20000,
  requestTimeout: 60000,
}).connect();

async function counts(id) {
  const out = { id, header: null, live: null, draft: null, liveSupply: null, draftSupply: null };
  const h = await pool.request().input("id", sqlMod.Int, id).query(`
    SELECT Id, Title, Key1, Key2, Key3, LEFT(ISNULL(Description,''),80) AS Description
    FROM dbo.MakeOverTransactions WITH (NOLOCK) WHERE Id=@id
  `);
  out.header = h.recordset[0] || null;
  const live = await pool.request().input("id", sqlMod.Int, id).query(`
    SELECT COUNT_BIG(*) AS c, MIN(MakeOverSupplyLocationId) AS sid
    FROM dbo.PayedMakeOvers WITH (NOLOCK) WHERE TransactionId=@id
  `);
  out.live = Number(live.recordset[0]?.c || 0);
  out.liveSupply = live.recordset[0]?.sid ?? null;
  try {
    const draft = await pool.request().input("id", sqlMod.Int, id).query(`
      SELECT COUNT_BIG(*) AS c, MIN(MakeOverSupplyLocationId) AS sid
      FROM dbo.PayedMakeOvers_Draft WITH (NOLOCK) WHERE TransactionId=@id
    `);
    out.draft = Number(draft.recordset[0]?.c || 0);
    out.draftSupply = draft.recordset[0]?.sid ?? null;
  } catch (e) {
    out.draft = `ERR ${e.message}`;
  }
  return out;
}

for (const id of [857, 858]) {
  console.log(JSON.stringify(await counts(id), null, 2));
}

const cancel858 = process.argv.includes("--cancel-858");
if (cancel858) {
  console.log("clearing draft + live + header for 858…");
  try {
    await pool.request().input("id", sqlMod.Int, 858).query(`
      DELETE FROM dbo.PayedMakeOvers_Draft WHERE TransactionId=@id
    `);
    console.log("draft deleted");
  } catch (e) {
    console.log("draft delete:", e.message);
  }
  const liveDel = await pool.request().input("id", sqlMod.Int, 858).query(`
    DELETE FROM dbo.PayedMakeOvers WHERE TransactionId=@id;
    SELECT @@ROWCOUNT AS n;
  `);
  console.log("live deleted", liveDel.recordset[0]);
  await pool.request().input("id", sqlMod.Int, 858).query(`
    UPDATE dbo.MakeOverTransactions SET Key2=NULL, Key3=NULL WHERE Id=@id
  `);
  const hdr = await pool.request().input("id", sqlMod.Int, 858).query(`
    DELETE FROM dbo.MakeOverTransactions WHERE Id=@id;
    SELECT @@ROWCOUNT AS n;
  `);
  console.log("header deleted", hdr.recordset[0]);
  console.log("after:", JSON.stringify(await counts(858), null, 2));
}

// Ensure 857 description carries #type for wizard restore if URL loses type
const patch857 = process.argv.includes("--patch-857-desc");
if (patch857) {
  const type = Number(process.argv.find((a) => a.startsWith("--type="))?.slice(7) || 39);
  await pool.request().input("id", sqlMod.Int, 857).input("d", sqlMod.NVarChar, `#${type} · توانمندسازی اعتیاد`).query(`
    UPDATE dbo.MakeOverTransactions
    SET Description = @d
    WHERE Id = @id AND (Description IS NULL OR Description NOT LIKE N'#%')
  `);
  console.log("patched 857 description if needed");
  console.log(JSON.stringify(await counts(857), null, 2));
}

await pool.close();
console.log("done");
