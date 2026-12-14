/**
 * Compare txn 10837 pay rows vs ops SELECT (ContinusPaymentSupplyLocationId=37).
 * Uses Windows auth to current DB target host from env / prod 155 if needed.
 */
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

function b64(v) {
  try {
    return Buffer.from(String(v || ""), "base64").toString("utf8");
  } catch {
    return "";
  }
}

const href = pathToFileURL(join(process.cwd(), "src/lib/db/sql-drivers.cjs")).href;
const mod = (await import(href)).default ?? (await import(href));

const TR = 10837;
const SUPPLY = 37;

async function runOn(label, open) {
  console.log("\n====", label, "====");
  const pool = await open();
  try {
    const hdr = await pool.request().query(`
      SELECT TOP 1 Id, Title, Ky, Year, AcceptorUserId, AcceptanceDateTime,
             RegistrationDate, RelatedTo
      FROM dbo.PayedTransaction WITH (NOLOCK) WHERE Id = ${TR}
    `);
    console.log("header", hdr.recordset[0] || null);

    const counts = await pool.request().query(`
      SELECT
        (SELECT COUNT(*) FROM dbo.PayedContinusPayment WITH (NOLOCK) WHERE TransactionId=${TR}) AS livePay,
        (SELECT COUNT(*) FROM dbo.PayedContinusPayment_Draft WITH (NOLOCK) WHERE TransactionId=${TR}) AS draftPay
    `).catch(async () => {
      const c = await pool.request().query(`
        SELECT COUNT(*) AS livePay FROM dbo.PayedContinusPayment WITH (NOLOCK) WHERE TransactionId=${TR}
      `);
      return { recordset: [{ livePay: c.recordset[0].livePay, draftPay: null }] };
    });
    console.log("pay counts", counts.recordset[0]);

    const cmp = await pool.request().query(`
      ;WITH pay AS (
        SELECT p.Id, p.PersonId, p.AccountNumber, p.Money, p.CenterRegistrarId
        FROM dbo.PayedContinusPayment AS p WITH (NOLOCK)
        WHERE p.TransactionId = ${TR}
      ),
      ops AS (
        SELECT
          p.Id AS PayId,
          p.PersonId,
          LTRIM(RTRIM(p.AccountNumber)) AS AccountNumber,
          p.Money,
          Person.NID,
          ContinusPayment.ReceiverNID,
          ContinusPayment.ContinusPaymentSupplyLocationId AS Supply37,
          LTRIM(RTRIM(i.ShebaNumber)) AS ibn
        FROM dbo.PayedContinusPayment AS p WITH (NOLOCK)
        INNER JOIN dbo.Person WITH (NOLOCK) ON p.PersonId = Person.ID
        LEFT JOIN dbo.ContinusPayment WITH (NOLOCK)
          ON Person.ID = ContinusPayment.PersonId
         AND ContinusPayment.ContinusPaymentSupplyLocationId = ${SUPPLY}
        LEFT JOIN dbo.IBN_AccountNumber_Calculate AS i WITH (NOLOCK)
          ON LTRIM(RTRIM(p.AccountNumber)) = LTRIM(RTRIM(i.AccountNumber))
        WHERE p.TransactionId = ${TR}
      )
      SELECT
        (SELECT COUNT(*) FROM pay) AS payRows,
        (SELECT COUNT(*) FROM ops WHERE Supply37 IS NOT NULL) AS withSupply37,
        (SELECT COUNT(*) FROM ops WHERE Supply37 IS NULL) AS withoutSupply37,
        (SELECT COUNT(*) FROM ops WHERE ibn IS NULL OR LTRIM(RTRIM(ibn)) = N'') AS missingIbn,
        (SELECT COUNT(*) FROM ops WHERE ibn IS NOT NULL AND LTRIM(RTRIM(ibn)) <> N'') AS hasIbn,
        (SELECT COUNT(DISTINCT PersonId) FROM pay) AS distinctPersons,
        (SELECT COUNT(*) FROM ops WHERE ReceiverNID IS NULL OR LTRIM(RTRIM(ReceiverNID))=N'') AS missingReceiverNid
    `);
    console.log("compare summary", cmp.recordset[0]);

    const sample = await pool.request().query(`
      SELECT TOP 8
        p.Id, p.PersonId, p.AccountNumber, p.Money,
        Person.NID, Person.FirstName, Person.LastName,
        ContinusPayment.ContinusPaymentSupplyLocationId AS SupplyLoc,
        ContinusPayment.ReceiverNID,
        LTRIM(RTRIM(i.ShebaNumber)) AS ibn
      FROM dbo.PayedContinusPayment AS p WITH (NOLOCK)
      INNER JOIN dbo.Person WITH (NOLOCK) ON p.PersonId = Person.ID
      LEFT JOIN dbo.ContinusPayment WITH (NOLOCK)
        ON Person.ID = ContinusPayment.PersonId
       AND ContinusPayment.ContinusPaymentSupplyLocationId = ${SUPPLY}
      LEFT JOIN dbo.IBN_AccountNumber_Calculate AS i WITH (NOLOCK)
        ON LTRIM(RTRIM(p.AccountNumber)) = LTRIM(RTRIM(i.AccountNumber))
      WHERE p.TransactionId = ${TR}
      ORDER BY CASE WHEN i.ShebaNumber IS NULL THEN 1 ELSE 0 END, i.ShebaNumber
    `);
    console.log("sample", sample.recordset);

    // supplies present on ContinusPayment for these persons
    const supplies = await pool.request().query(`
      SELECT TOP 20 cp.ContinusPaymentSupplyLocationId AS supplyId, COUNT(*) AS n
      FROM dbo.PayedContinusPayment AS p WITH (NOLOCK)
      INNER JOIN dbo.ContinusPayment AS cp WITH (NOLOCK) ON cp.PersonId = p.PersonId
      WHERE p.TransactionId = ${TR}
      GROUP BY cp.ContinusPaymentSupplyLocationId
      ORDER BY COUNT(*) DESC
    `);
    console.log("ContinusPayment supplies for pay persons", supplies.recordset);
  } finally {
    await pool.close();
  }
}

// Prefer lab (Windows), then prod SQL auth
const labCs =
  process.env.PAYDISK_TEST_SQL_CONNECTION?.replace(/;?\s*LoginTimeout\s*=\s*[^;]*/gi, "") ||
  "Driver={ODBC Driver 17 for SQL Server};Server=10.0.28.10;Database=DB_Mostamary;Trusted_Connection=Yes;TrustServerCertificate=Yes;";

const win = mod.loadWindows();
try {
  await runOn("lab/windows " + labCs.split(";")[1], async () =>
    new win.ConnectionPool({ connectionString: labCs, connectionTimeout: 15000 }).connect(),
  );
} catch (e) {
  console.log("lab failed", e.message);
}

const host = process.env.PAYDISK_SQL_HOST || "10.1.0.155";
const db = process.env.PAYDISK_SQL_PROD_DATABASE || "DB_Mostamary";
const user = process.env.PAYDISK_SQL_USER || "";
const pass = process.env.PAYDISK_SQL_PASSWORD || b64(process.env.PAYDISK_SQL_PASSWORD_B64);
if (user && pass) {
  const ted = mod.loadTedious();
  try {
    await runOn("prod " + host, async () =>
      new ted.ConnectionPool({
        server: host,
        database: db,
        user,
        password: pass,
        options: {
          encrypt: false,
          trustServerCertificate: true,
        },
        connectionTimeout: 15000,
        requestTimeout: 120000,
      }).connect(),
    );
  } catch (e) {
    console.log("prod failed", e.message);
  }
}
