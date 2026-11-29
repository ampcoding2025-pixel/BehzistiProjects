import sql from "mssql";
import { loadEnvLocal } from "./_load-env-local.mjs";

const env = loadEnvLocal(import.meta.url);
function sqlPassword() {
  const b64 = (env.PAYDISK_SQL_PASSWORD_B64 || "").trim();
  if (b64) {
    try {
      return Buffer.from(b64, "base64").toString("utf8");
    } catch {
      /* */
    }
  }
  return (env.PAYDISK_SQL_PASSWORD || "").trim();
}

const trId = Number(process.argv[2] || 10841);
const pool = await sql.connect({
  server: env.PAYDISK_SQL_HOST || "10.1.0.155",
  port: Number(env.PAYDISK_SQL_PORT || 1433),
  database: env.PAYDISK_SQL_PROD_DATABASE || "DB_Mostamary",
  user: env.PAYDISK_SQL_USER,
  password: sqlPassword(),
  options: {
    encrypt: env.PAYDISK_SQL_PROD_ENCRYPT === "true",
    trustServerCertificate: env.PAYDISK_SQL_TRUST_CERT !== "false",
  },
  requestTimeout: 300000,
});

async function q(label, text) {
  const t0 = Date.now();
  const rs = await pool.request().input("id", sql.Int, trId).query(text);
  console.log(`\n=== ${label} (${Date.now() - t0}ms) ===`);
  console.log(rs.recordset);
  return rs.recordset;
}

await q("live vs draft counts", `
  SELECT
    (SELECT COUNT_BIG(*) FROM dbo.PayedContinusPayment WITH (NOLOCK) WHERE TransactionId=@id) AS liveCnt,
    (SELECT COUNT_BIG(*) FROM dbo.PayedContinusPayment_Draft WITH (NOLOCK) WHERE TransactionId=@id) AS draftCnt
`);

await q("pay uniqueness", `
  SELECT
    COUNT_BIG(*) AS rows,
    COUNT_BIG(DISTINCT Id) AS distinctId,
    COUNT_BIG(DISTINCT CONCAT(PersonId, N':', SupplyLocationId, N':', AccountNumber)) AS distinctKey,
    COUNT_BIG(DISTINCT PersonId) AS distinctPerson
  FROM dbo.PayedContinusPayment WITH (NOLOCK)
  WHERE TransactionId=@id
`);

await q("duplicate pay keys", `
  SELECT TOP 10 PersonId, SupplyLocationId, AccountNumber, COUNT_BIG(*) AS cnt
  FROM dbo.PayedContinusPayment WITH (NOLOCK)
  WHERE TransactionId=@id
  GROUP BY PersonId, SupplyLocationId, AccountNumber
  HAVING COUNT_BIG(*) > 1
  ORDER BY COUNT_BIG(*) DESC
`);

await q("header money/desc", `
  SELECT Id, Ky, Year, Description, FileName,
         (SELECT SUM(CONVERT(bigint, Money)) FROM dbo.PayedContinusPayment WITH (NOLOCK) WHERE TransactionId=@id) AS moneySum
  FROM dbo.PayedTransaction WITH (NOLOCK) WHERE Id=@id
`);

// Stream first 3 and count streamed rows for a small TOP query to validate stream API
{
  const req = pool.request();
  req.stream = true;
  req.input("id", sql.Int, trId);
  let n = 0;
  const t0 = Date.now();
  await new Promise((resolve, reject) => {
    req.on("row", () => {
      n += 1;
    });
    req.on("error", reject);
    req.on("done", resolve);
    req.query(`
      SELECT TOP (10000) l.Id
      FROM dbo.PayedContinusPayment AS l WITH (NOLOCK)
      INNER JOIN dbo.Person WITH (NOLOCK) ON l.PersonId = Person.ID
      INNER JOIN dbo.Center WITH (NOLOCK) ON l.CenterRegistrarId = Center.CenterId
      INNER JOIN dbo.City WITH (NOLOCK) ON Center.CityID = City.CityId
      INNER JOIN dbo.Province WITH (NOLOCK) ON City.ProvinceId = Province.ProvinceId
      LEFT JOIN dbo.ContinusPayment AS cp WITH (NOLOCK)
        ON cp.PersonId = l.PersonId
       AND cp.ContinusPaymentSupplyLocationId = l.SupplyLocationId
      LEFT JOIN dbo.IBN_AccountNumber_Calculate AS i WITH (NOLOCK)
        ON i.AccountNumber = l.AccountNumber
      WHERE l.TransactionId = @id
      ORDER BY l.Id
    `).catch(reject);
  });
  console.log(`\n=== stream TOP 10000 export-shaped (${Date.now() - t0}ms) ===`);
  console.log({ streamedRows: n });
}

// How many IBN dups exist overall for accounts in this txn?
await q("ibn dup accounts used by txn", `
  SELECT COUNT_BIG(*) AS accountsWithIbnDup
  FROM (
    SELECT l.AccountNumber
    FROM dbo.PayedContinusPayment AS l WITH (NOLOCK)
    WHERE l.TransactionId=@id
    GROUP BY l.AccountNumber
  ) a
  CROSS APPLY (
    SELECT COUNT_BIG(*) AS c
    FROM dbo.IBN_AccountNumber_Calculate AS i WITH (NOLOCK)
    WHERE i.AccountNumber = a.AccountNumber
  ) x
  WHERE x.c > 1
`);

await pool.close();
