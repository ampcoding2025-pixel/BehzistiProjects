/**
 * For supply ids 39,43,27,28,29 — find recent MakeOver txns and draft/live counts.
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

const supplyIds = [39, 43, 27, 28, 29];

const pool = await new sqlMod.ConnectionPool({
  server: host,
  database,
  user,
  password,
  options: { encrypt, trustServerCertificate: true, enableArithAbort: true },
  connectionTimeout: 20000,
  requestTimeout: 120000,
}).connect();

console.log("connected", host, database);

// Recent headers that look like these supplies (Description #id or short title / pay rows)
const hdr = await pool.request().query(`
  SELECT TOP 40
    t.Id,
    LEFT(ISNULL(t.Title,N''), 60) AS Title,
    LEFT(ISNULL(t.Description,N''), 50) AS Description,
    t.Key2,
    t.Key3,
    CASE WHEN TRY_CONVERT(int, NULLIF(LTRIM(RTRIM(
      CASE WHEN t.Description LIKE N'#%' THEN SUBSTRING(t.Description, 2, 10) ELSE NULL END
    )), N'')) IS NOT NULL
      THEN TRY_CONVERT(int, LEFT(LTRIM(STUFF(t.Description, 1, 1, N'')), 10))
      ELSE NULL END AS DescSupplyGuess
  FROM dbo.MakeOverTransactions t WITH (NOLOCK)
  ORDER BY t.Id DESC
`);

console.log("\n=== recent MakeOverTransactions (top 40) ===");
for (const r of hdr.recordset) {
  console.log(
    `#${r.Id} desc=${r.Description} key2=${r.Key2 || "-"} | ${r.Title}`,
  );
}

for (const sid of supplyIds) {
  console.log(`\n======== supply #${sid} ========`);
  // Txns with this supply on live or draft pay rows
  const rs = await pool.request().input("sid", sqlMod.Int, sid).query(`
    SELECT
      x.TransactionId AS Id,
      MAX(x.src) AS Sources,
      SUM(CASE WHEN x.src = N'live' THEN 1 ELSE 0 END) AS LiveRows,
      SUM(CASE WHEN x.src = N'draft' THEN 1 ELSE 0 END) AS DraftRows,
      SUM(CASE WHEN x.src = N'live' THEN ISNULL(x.UniverseSubsidy,0) ELSE 0 END) AS LiveUniverseSum,
      SUM(CASE WHEN x.src = N'draft' THEN ISNULL(x.UniverseSubsidy,0) ELSE 0 END) AS DraftUniverseSum,
      SUM(CASE WHEN x.src = N'live' THEN ISNULL(x.LocalSubsidy,0)+ISNULL(x.UniverseSubsidy,0) ELSE 0 END) AS LiveLocalPlusUniverse,
      SUM(CASE WHEN x.src = N'draft' THEN ISNULL(x.LocalSubsidy,0)+ISNULL(x.UniverseSubsidy,0) ELSE 0 END) AS DraftLocalPlusUniverse
    FROM (
      SELECT TransactionId, N'live' AS src, LocalSubsidy, UniverseSubsidy
      FROM dbo.PayedMakeOvers WITH (NOLOCK)
      WHERE MakeOverSupplyLocationId = @sid
      UNION ALL
      SELECT TransactionId, N'draft' AS src, LocalSubsidy, UniverseSubsidy
      FROM dbo.PayedMakeOvers_Draft WITH (NOLOCK)
      WHERE MakeOverSupplyLocationId = @sid
    ) x
    GROUP BY x.TransactionId
    ORDER BY x.TransactionId DESC
  `);

  const rows = rs.recordset || [];
  if (!rows.length) {
    console.log("  (no pay rows live or draft for this supply)");
    continue;
  }
  // Show last ~15 txn ids for this supply
  for (const r of rows.slice(0, 15)) {
    const live = Number(r.LiveRows || 0);
    const draft = Number(r.DraftRows || 0);
    let note = "";
    if (draft > 0 && live === 0) note = "DRAFT_ONLY — can promote/rerun";
    else if (draft > 0 && live > 0) note = "BOTH draft+live";
    else if (live > 0 && draft === 0) note = "LIVE_ONLY — draft empty";
    console.log(
      `  txn #${r.Id}: live=${live} draft=${draft}` +
        ` | U-sum live=${Number(r.LiveUniverseSum || 0)} draft=${Number(r.DraftUniverseSum || 0)}` +
        ` | L+U live=${Number(r.LiveLocalPlusUniverse || 0)} draft=${Number(r.DraftLocalPlusUniverse || 0)}` +
        ` | ${note}`,
    );
  }
  if (rows.length > 15) console.log(`  … +${rows.length - 15} older txns`);
}

// Explicit check for recent wizard ids around 857–870 if present
console.log("\n=== focus 855–870 ===");
for (let id = 855; id <= 870; id++) {
  const h = await pool.request().input("id", sqlMod.Int, id).query(`
    SELECT Id, LEFT(ISNULL(Description,N''),40) AS Description, Key2
    FROM dbo.MakeOverTransactions WITH (NOLOCK) WHERE Id=@id
  `);
  if (!h.recordset[0]) continue;
  const live = await pool.request().input("id", sqlMod.Int, id).query(`
    SELECT COUNT_BIG(*) AS c,
      SUM(ISNULL(UniverseSubsidy,0)) AS u,
      SUM(ISNULL(LocalSubsidy,0)+ISNULL(UniverseSubsidy,0)) AS lu,
      MIN(MakeOverSupplyLocationId) AS sid
    FROM dbo.PayedMakeOvers WITH (NOLOCK) WHERE TransactionId=@id
  `);
  let draft = { c: 0, u: 0, lu: 0, sid: null };
  try {
    const d = await pool.request().input("id", sqlMod.Int, id).query(`
      SELECT COUNT_BIG(*) AS c,
        SUM(ISNULL(UniverseSubsidy,0)) AS u,
        SUM(ISNULL(LocalSubsidy,0)+ISNULL(UniverseSubsidy,0)) AS lu,
        MIN(MakeOverSupplyLocationId) AS sid
      FROM dbo.PayedMakeOvers_Draft WITH (NOLOCK) WHERE TransactionId=@id
    `);
    draft = d.recordset[0];
  } catch {
    /* no draft table */
  }
  const L = live.recordset[0];
  console.log(
    `#${id} desc=${h.recordset[0].Description} key2=${h.recordset[0].Key2 || "-"}` +
      ` | live=${L.c} sid=${L.sid} U=${L.u} L+U=${L.lu}` +
      ` | draft=${draft.c} sid=${draft.sid} U=${draft.u} L+U=${draft.lu}`,
  );
}

await pool.close();
console.log("\ndone");
