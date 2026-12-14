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
const pwd =
  (process.env.PAYDISK_SQL_PASSWORD || "").trim() ||
  b64(process.env.PAYDISK_SQL_PASSWORD_B64);

const pool = await new sql.ConnectionPool({
  server: "10.1.0.155",
  database: "DB_Mostamary",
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
  SELECT Id, Title, Ky, Year, Description, ListToken, FileName, ExportToken,
         AcceptorUserId, AcceptanceDateTime
  FROM dbo.PayedTransaction WITH (NOLOCK) WHERE Id = 10846
`);
console.log("header", hdr.recordset[0]);

const trig = await pool.request().query(`
  SELECT
    t.name AS trigger_name,
    OBJECT_SCHEMA_NAME(t.parent_id) AS sch,
    OBJECT_NAME(t.parent_id) AS tbl,
    t.is_disabled,
    t.is_instead_of_trigger,
    OBJECTPROPERTY(t.object_id, 'ExecIsTriggerDisabled') AS exec_disabled
  FROM sys.triggers t
  WHERE OBJECT_NAME(t.parent_id) IN (
    'PayedContinusPayment',
    'PayedContinusPayment_Draft',
    'PayedTransaction',
    'ContinusPayment',
    'IBN_AccountNumber',
    'IBN_AccountNumber_Calculate',
    'MakeOverTransactions'
  )
  OR t.name LIKE '%Payed%'
  OR t.name LIKE '%Parastar%'
  OR t.name LIKE '%Mostamar%'
  ORDER BY tbl, trigger_name
`);
console.log("triggers", trig.recordset);

// Trigger definitions that mention ROLLBACK
const defs = await pool.request().query(`
  SELECT OBJECT_SCHEMA_NAME(o.parent_object_id) AS sch,
         OBJECT_NAME(o.parent_object_id) AS tbl,
         o.name AS trigger_name,
         m.definition
  FROM sys.sql_modules m
  INNER JOIN sys.objects o ON o.object_id = m.object_id
  WHERE o.type = 'TR'
    AND (
      OBJECT_NAME(o.parent_object_id) IN (
        'PayedContinusPayment','PayedContinusPayment_Draft','PayedTransaction'
      )
      OR m.definition LIKE N'%PayedContinusPayment%'
      OR m.definition LIKE N'%ROLLBACK%'
    )
`);
for (const row of defs.recordset) {
  const d = String(row.definition || "");
  const hasRollback = /ROLLBACK/i.test(d);
  const snip = d.slice(0, 800).replace(/\s+/g, " ");
  console.log("\n---", row.sch + "." + row.tbl, row.trigger_name, "rollback=", hasRollback);
  console.log(snip);
}

// Try the ops-shaped SELECT that payList uses (draft) — does it error?
try {
  const list = await pool.request().query(`
    SELECT TOP 5
      Person.NID AS NIDMadadjo,
      p.AccountNumber,
      LTRIM(RTRIM(i.ShebaNumber)) AS sheba,
      COALESCE(NULLIF(LTRIM(RTRIM(cp.ReceiverNID)), N''), CAST(Person.NID AS nvarchar(30))) AS NIDSahebHesab,
      p.Money
    FROM dbo.PayedContinusPayment_Draft AS p WITH (NOLOCK)
    INNER JOIN dbo.Person WITH (NOLOCK) ON p.PersonId = Person.ID
    INNER JOIN dbo.Center WITH (NOLOCK) ON p.CenterRegistrarId = Center.CenterId
    INNER JOIN dbo.City WITH (NOLOCK) ON Center.CityID = City.CityId
    INNER JOIN dbo.Province WITH (NOLOCK) ON City.ProvinceId = Province.ProvinceId
    LEFT JOIN dbo.ContinusPayment AS cp WITH (NOLOCK)
      ON cp.PersonId = p.PersonId
     AND cp.ContinusPaymentSupplyLocationId = p.SupplyLocationId
    LEFT JOIN dbo.IBN_AccountNumber_Calculate AS i WITH (NOLOCK)
      ON LTRIM(RTRIM(i.AccountNumber)) = LTRIM(RTRIM(p.AccountNumber))
    WHERE p.TransactionId = 10846
    ORDER BY p.Id DESC
  `);
  console.log("\npayList-shaped SELECT OK", list.recordset.length, list.recordset[0]);
} catch (e) {
  console.log("\npayList-shaped SELECT FAIL", e.message);
}

// ibn dup check
try {
  const ibn = await pool.request().query(`
    SELECT TOP 5 AccountNumber, COUNT_BIG(*) AS dupCount
    FROM dbo.IBN_AccountNumber WITH (NOLOCK)
    GROUP BY AccountNumber
    HAVING COUNT_BIG(*) > 1
    ORDER BY COUNT_BIG(*) DESC
  `);
  console.log("ibn-dup OK", ibn.recordset.length);
} catch (e) {
  console.log("ibn-dup FAIL", e.message);
}

await pool.close();
