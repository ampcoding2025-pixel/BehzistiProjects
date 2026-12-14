import { readFileSync } from "fs";
import { createRequire } from "module";
import { join } from "path";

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

const require = createRequire(join(process.cwd(), "package.json"));
const sql = require("mssql");
const TR = 10846;
const SUPPLY = 37;

const pwd =
  (process.env.PAYDISK_SQL_PASSWORD || "").trim() ||
  b64(process.env.PAYDISK_SQL_PASSWORD_B64);

const pool = await new sql.ConnectionPool({
  server: process.env.PAYDISK_SQL_HOST || "10.1.0.155",
  database: process.env.PAYDISK_SQL_PROD_DATABASE || "DB_Mostamary",
  user: process.env.PAYDISK_SQL_USER || "alipoor2",
  password: pwd,
  options: {
    encrypt: process.env.PAYDISK_SQL_PROD_ENCRYPT === "true",
    trustServerCertificate: true,
  },
  connectionTimeout: 20000,
  requestTimeout: 120000,
}).connect();

const hdr = await pool.request().query(`
  SELECT Id, Title, Ky, Year, UserRegistrarId, Description
  FROM dbo.PayedTransaction WITH (NOLOCK) WHERE Id = ${TR}
`);
console.log("header", hdr.recordset[0] || null);

const counts = await pool.request().query(`
  SELECT
    (SELECT COUNT_BIG(*) FROM dbo.PayedContinusPayment WITH (NOLOCK) WHERE TransactionId=${TR}) AS live,
    (SELECT COUNT_BIG(*) FROM dbo.PayedContinusPayment_Draft WITH (NOLOCK) WHERE TransactionId=${TR}) AS draft
`);
console.log("pay counts", counts.recordset[0]);

const live = Number(counts.recordset[0]?.live || 0);
const draft = Number(counts.recordset[0]?.draft || 0);
const table =
  live > 0
    ? "dbo.PayedContinusPayment"
    : draft > 0
      ? "dbo.PayedContinusPayment_Draft"
      : null;

if (!table) {
  console.log("NO_PAY_ROWS — calc not run; ops SELECT would return 0 rows for this TrId");
  await pool.close();
  process.exit(0);
}

const sample = await pool.request().query(`
  SELECT TOP 3
    p.Id, p.PersonId, p.AccountNumber, p.Money, p.SupplyLocationId,
    Person.NID, Person.FirstName, Person.LastName,
    Center.CenterTitle, City.CityTitle, Province.ProvinceTitle,
    LTRIM(RTRIM(i.ShebaNumber)) AS ibn,
    ContinusPayment.ReceiverNID, ContinusPayment.ReceiverTitle,
    ContinusPayment.ContinusPaymentSupplyLocationId AS cpSupply
  FROM ${table} AS p WITH (NOLOCK)
  INNER JOIN dbo.Person WITH (NOLOCK) ON p.PersonId = Person.ID
  INNER JOIN dbo.Center WITH (NOLOCK) ON p.CenterRegistrarId = Center.CenterId
  INNER JOIN dbo.City WITH (NOLOCK) ON Center.CityID = City.CityId
  INNER JOIN dbo.Province WITH (NOLOCK) ON City.ProvinceId = Province.ProvinceId
  LEFT OUTER JOIN dbo.ContinusPayment WITH (NOLOCK)
    ON Person.ID = ContinusPayment.PersonId
   AND ContinusPayment.ContinusPaymentSupplyLocationId = ${SUPPLY}
  LEFT OUTER JOIN dbo.IBN_AccountNumber_Calculate AS i WITH (NOLOCK)
    ON LTRIM(RTRIM(p.AccountNumber)) = LTRIM(RTRIM(i.AccountNumber))
  WHERE p.TransactionId = ${TR}
  ORDER BY ibn
`);
console.log("ops-shaped sample from", table, sample.recordset);

const cmp = await pool.request().query(`
  SELECT
    COUNT_BIG(*) AS payRows,
    SUM(CASE WHEN cp.ContinusPaymentId IS NOT NULL THEN 1 ELSE 0 END) AS withSupply37,
    SUM(CASE WHEN i.AccountNumber IS NOT NULL
              AND NULLIF(LTRIM(RTRIM(i.ShebaNumber)), N'') IS NOT NULL THEN 1 ELSE 0 END) AS withIbn,
    SUM(CASE WHEN NULLIF(LTRIM(RTRIM(cp.ReceiverNID)), N'') IS NULL THEN 1 ELSE 0 END) AS missingReceiverNid
  FROM ${table} AS p WITH (NOLOCK)
  LEFT JOIN dbo.ContinusPayment AS cp WITH (NOLOCK)
    ON cp.PersonId = p.PersonId
   AND cp.ContinusPaymentSupplyLocationId = ${SUPPLY}
  LEFT JOIN dbo.IBN_AccountNumber_Calculate AS i WITH (NOLOCK)
    ON LTRIM(RTRIM(i.AccountNumber)) = LTRIM(RTRIM(p.AccountNumber))
  WHERE p.TransactionId = ${TR}
`);
console.log("compare vs supply37", cmp.recordset[0]);

await pool.close();
