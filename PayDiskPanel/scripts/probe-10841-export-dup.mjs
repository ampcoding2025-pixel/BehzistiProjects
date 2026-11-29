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
  pool: { max: 2 },
});

async function q(label, text) {
  const t0 = Date.now();
  const rs = await pool.request().input("id", sql.Int, trId).query(text);
  console.log(`\n=== ${label} (${Date.now() - t0}ms) ===`);
  console.log(rs.recordset);
  return rs.recordset;
}

await q("pay rows", `
  SELECT COUNT_BIG(*) AS payCnt
  FROM dbo.PayedContinusPayment WITH (NOLOCK)
  WHERE TransactionId=@id
`);

await q("export-shaped join count (cp + ibn calc)", `
  SELECT COUNT_BIG(*) AS exportCnt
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
`);

await q("join only ContinusPayment", `
  SELECT COUNT_BIG(*) AS cnt
  FROM dbo.PayedContinusPayment AS l WITH (NOLOCK)
  LEFT JOIN dbo.ContinusPayment AS cp WITH (NOLOCK)
    ON cp.PersonId = l.PersonId
   AND cp.ContinusPaymentSupplyLocationId = l.SupplyLocationId
  WHERE l.TransactionId = @id
`);

await q("join only IBN Calculate", `
  SELECT COUNT_BIG(*) AS cnt
  FROM dbo.PayedContinusPayment AS l WITH (NOLOCK)
  LEFT JOIN dbo.IBN_AccountNumber_Calculate AS i WITH (NOLOCK)
    ON i.AccountNumber = l.AccountNumber
  WHERE l.TransactionId = @id
`);

await q("pay rows with multi ContinusPayment matches", `
  SELECT COUNT_BIG(*) AS payRowsWithMultiCp
  FROM (
    SELECT l.Id
    FROM dbo.PayedContinusPayment AS l WITH (NOLOCK)
    INNER JOIN dbo.ContinusPayment AS cp WITH (NOLOCK)
      ON cp.PersonId = l.PersonId
     AND cp.ContinusPaymentSupplyLocationId = l.SupplyLocationId
    WHERE l.TransactionId = @id
    GROUP BY l.Id
    HAVING COUNT_BIG(*) > 1
  ) x
`);

await q("pay rows with multi IBN Calculate matches", `
  SELECT COUNT_BIG(*) AS payRowsWithMultiIbn
  FROM (
    SELECT l.Id
    FROM dbo.PayedContinusPayment AS l WITH (NOLOCK)
    INNER JOIN dbo.IBN_AccountNumber_Calculate AS i WITH (NOLOCK)
      ON i.AccountNumber = l.AccountNumber
    WHERE l.TransactionId = @id
    GROUP BY l.Id
    HAVING COUNT_BIG(*) > 1
  ) x
`);

await q("sample multi-cp top5", `
  SELECT TOP 5 l.Id, l.PersonId, l.SupplyLocationId, COUNT_BIG(*) AS cpMatches
  FROM dbo.PayedContinusPayment AS l WITH (NOLOCK)
  INNER JOIN dbo.ContinusPayment AS cp WITH (NOLOCK)
    ON cp.PersonId = l.PersonId
   AND cp.ContinusPaymentSupplyLocationId = l.SupplyLocationId
  WHERE l.TransactionId = @id
  GROUP BY l.Id, l.PersonId, l.SupplyLocationId
  HAVING COUNT_BIG(*) > 1
  ORDER BY COUNT_BIG(*) DESC
`);

await q("sample multi-ibn top5", `
  SELECT TOP 5 l.AccountNumber, COUNT_BIG(*) AS ibnRows
  FROM dbo.PayedContinusPayment AS l WITH (NOLOCK)
  INNER JOIN dbo.IBN_AccountNumber_Calculate AS i WITH (NOLOCK)
    ON i.AccountNumber = l.AccountNumber
  WHERE l.TransactionId = @id
  GROUP BY l.AccountNumber
  HAVING COUNT_BIG(*) > 1
  ORDER BY COUNT_BIG(*) DESC
`);

await q("export with OUTER APPLY cp + OUTER APPLY ibn (deduped)", `
  SELECT COUNT_BIG(*) AS exportCntDeduped
  FROM dbo.PayedContinusPayment AS l WITH (NOLOCK)
  INNER JOIN dbo.Person WITH (NOLOCK) ON l.PersonId = Person.ID
  INNER JOIN dbo.Center WITH (NOLOCK) ON l.CenterRegistrarId = Center.CenterId
  INNER JOIN dbo.City WITH (NOLOCK) ON Center.CityID = City.CityId
  INNER JOIN dbo.Province WITH (NOLOCK) ON City.ProvinceId = Province.ProvinceId
  OUTER APPLY (
    SELECT TOP (1) cp.ReceiverNID
    FROM dbo.ContinusPayment AS cp WITH (NOLOCK)
    WHERE cp.PersonId = l.PersonId
      AND cp.ContinusPaymentSupplyLocationId = l.SupplyLocationId
  ) AS cp
  OUTER APPLY (
    SELECT TOP (1) i.ShebaNumber
    FROM dbo.IBN_AccountNumber_Calculate AS i WITH (NOLOCK)
    WHERE i.AccountNumber = l.AccountNumber
      AND i.ShebaNumber IS NOT NULL
      AND LTRIM(RTRIM(i.ShebaNumber)) <> N''
    ORDER BY i.ShebaNumber
  ) AS i
  WHERE l.TransactionId = @id
`);

await pool.close();
