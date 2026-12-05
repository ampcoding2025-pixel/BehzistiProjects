/**
 * List MakeOver txns that have draft pay rows but no live rows (not promoted yet).
 * Optionally filter headers registered today (server local date).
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

const pool = await new sqlMod.ConnectionPool({
  server: host,
  database,
  user,
  password,
  options: { encrypt, trustServerCertificate: true, enableArithAbort: true },
  connectionTimeout: 20000,
  requestTimeout: 180000,
}).connect();

console.log("connected", host, database);

const rs = await pool.request().query(`
  SELECT
    t.Id,
    LEFT(ISNULL(t.Title, N''), 70) AS Title,
    LEFT(ISNULL(t.Description, N''), 50) AS Description,
    t.Date AS TxnDate,
    t.RegistrationDateTime,
    t.Key2,
    d.DraftRows,
    d.DraftSupply,
    d.DraftUniverseSum,
    ISNULL(l.LiveRows, 0) AS LiveRows
  FROM dbo.MakeOverTransactions t WITH (NOLOCK)
  INNER JOIN (
    SELECT
      TransactionId,
      COUNT_BIG(*) AS DraftRows,
      MIN(MakeOverSupplyLocationId) AS DraftSupply,
      SUM(ISNULL(UniverseSubsidy, 0)) AS DraftUniverseSum
    FROM dbo.PayedMakeOvers_Draft WITH (NOLOCK)
    GROUP BY TransactionId
  ) d ON d.TransactionId = t.Id
  LEFT JOIN (
    SELECT TransactionId, COUNT_BIG(*) AS LiveRows
    FROM dbo.PayedMakeOvers WITH (NOLOCK)
    GROUP BY TransactionId
  ) l ON l.TransactionId = t.Id
  WHERE ISNULL(l.LiveRows, 0) = 0
  ORDER BY t.Id DESC
`);

const all = rs.recordset || [];
console.log(`\nAll draft-only (no live): ${all.length}`);

const today = await pool.request().query(`SELECT CONVERT(date, GETDATE()) AS Today, GETDATE() AS Now`);
console.log("SQL Server today:", today.recordset[0]);

const todayOnly = all.filter((r) => {
  const reg = r.RegistrationDateTime ? new Date(r.RegistrationDateTime) : null;
  const txnDate = r.TxnDate ? new Date(r.TxnDate) : null;
  const serverToday = new Date(today.recordset[0].Today);
  const y = serverToday.getUTCFullYear();
  const m = serverToday.getUTCMonth();
  const d = serverToday.getUTCDate();
  const isSameDay = (dt) =>
    !!dt &&
    !Number.isNaN(dt.getTime()) &&
    dt.getFullYear() === y &&
    dt.getMonth() === m &&
    dt.getDate() === d;
  // "today" = registered today OR txn Date = today
  return isSameDay(reg) || isSameDay(txnDate);
});

function print(rows, label) {
  console.log(`\n=== ${label} (${rows.length}) ===`);
  for (const r of rows) {
    console.log(
      `#${r.Id} supply≈${r.DraftSupply} draftRows=${r.DraftRows}` +
        ` U-sum=${Number(r.DraftUniverseSum || 0)}` +
        ` key2=${r.Key2 || "-"}` +
        `\n    desc=${r.Description}` +
        `\n    title=${r.Title}` +
        `\n    date=${r.TxnDate} reg=${r.RegistrationDateTime}`,
    );
  }
}

print(todayOnly, "Draft-only for TODAY (reg or Date = server today)");
print(
  all.filter((r) => !todayOnly.includes(r)),
  "Draft-only older (not today)",
);

// Also show recent 850+ status (empty / draft-only / both / live)
const recent = await pool.request().query(`
  SELECT t.Id,
    LEFT(ISNULL(t.Description, N''), 45) AS Description,
    CASE WHEN t.Key2 IS NULL OR LTRIM(RTRIM(t.Key2)) = N'' THEN 0 ELSE 1 END AS HasKey2,
    CONVERT(date, t.Date) AS TxnDate,
    CONVERT(date, TRY_CONVERT(datetime, t.RegistrationDateTime)) AS RegDate,
    ISNULL(d.c, 0) AS DraftRows,
    ISNULL(l.c, 0) AS LiveRows
  FROM dbo.MakeOverTransactions t WITH (NOLOCK)
  LEFT JOIN (
    SELECT TransactionId, COUNT_BIG(*) AS c
    FROM dbo.PayedMakeOvers_Draft WITH (NOLOCK)
    GROUP BY TransactionId
  ) d ON d.TransactionId = t.Id
  LEFT JOIN (
    SELECT TransactionId, COUNT_BIG(*) AS c
    FROM dbo.PayedMakeOvers WITH (NOLOCK)
    GROUP BY TransactionId
  ) l ON l.TransactionId = t.Id
  WHERE t.Id >= 850
  ORDER BY t.Id DESC
`);
console.log("\n=== status Id>=850 ===");
for (const r of recent.recordset) {
  const dr = Number(r.DraftRows);
  const lv = Number(r.LiveRows);
  const flag =
    dr > 0 && lv === 0
      ? "DRAFT_ONLY"
      : dr > 0 && lv > 0
        ? "BOTH"
        : lv > 0
          ? "LIVE"
          : "EMPTY";
  console.log(
    `#${r.Id} ${flag} draft=${dr} live=${lv} key2=${r.HasKey2 ? "Y" : "-"} date=${r.TxnDate} reg=${r.RegDate} ${r.Description}`,
  );
}

const anyDraft = await pool.request().query(`
  SELECT COUNT_BIG(*) AS draftRows, COUNT(DISTINCT TransactionId) AS draftTxns
  FROM dbo.PayedMakeOvers_Draft WITH (NOLOCK)
`);
console.log("\nDraft table totals:", anyDraft.recordset[0]);

await pool.close();
console.log("\ndone");
