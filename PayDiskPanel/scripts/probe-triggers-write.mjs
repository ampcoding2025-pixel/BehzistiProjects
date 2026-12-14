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
  (process.env.PAYDISK_SQL_WRITE_PASSWORD || "").trim() ||
  b64(process.env.PAYDISK_SQL_WRITE_PASSWORD_B64);

const pool = await new sql.ConnectionPool({
  server: "10.1.0.155",
  database: "DB_Mostamary",
  user: process.env.PAYDISK_SQL_WRITE_USER || "behqlik",
  password: pwd,
  options: { encrypt: false, trustServerCertificate: true },
  connectionTimeout: 20000,
  requestTimeout: 90000,
}).connect();

console.log("connected as", process.env.PAYDISK_SQL_WRITE_USER || "behqlik");

const t = await pool.request().query(`
  SELECT t.name, OBJECT_SCHEMA_NAME(t.parent_id) sch, OBJECT_NAME(t.parent_id) tbl,
         t.is_disabled, t.is_instead_of_trigger
  FROM sys.triggers t
  WHERE parent_class = 1
  ORDER BY tbl, name
`);
const interesting = t.recordset.filter(
  (r) =>
    /Payed|Continus|IBN|Transaction|Draft|Promote/i.test(String(r.tbl || "")) ||
    /Payed|Continus|Mostamar|Parastar|Promote|Draft/i.test(String(r.name || "")),
);
console.log("interesting triggers", interesting);

const rb = await pool.request().query(`
  SELECT o.name AS trigger_name,
         OBJECT_SCHEMA_NAME(o.parent_object_id) AS sch,
         OBJECT_NAME(o.parent_object_id) AS tbl,
         CASE WHEN m.definition LIKE N'%ROLLBACK%' THEN 1 ELSE 0 END AS has_rollback
  FROM sys.sql_modules m
  INNER JOIN sys.objects o ON o.object_id = m.object_id
  WHERE o.type = 'TR'
    AND (
      m.definition LIKE N'%ROLLBACK%'
      OR OBJECT_NAME(o.parent_object_id) LIKE N'%Payed%'
      OR OBJECT_NAME(o.parent_object_id) LIKE N'%Continus%'
    )
`);
console.log("rollback/payed triggers", rb.recordset);

for (const row of rb.recordset.slice(0, 15)) {
  const def = await pool.request().input("n", sql.NVarChar, row.trigger_name)
    .query(`
      SELECT m.definition
      FROM sys.sql_modules m
      INNER JOIN sys.objects o ON o.object_id = m.object_id
      WHERE o.name = @n AND o.type = 'TR'
    `);
  const d = String(def.recordset[0]?.definition || "").replace(/\s+/g, " ").slice(0, 1200);
  console.log("\n====", row.sch + "." + row.tbl, row.trigger_name, "rb=", row.has_rollback);
  console.log(d);
}

// Simulate promote of ONE row into live — does trigger fire?
try {
  const tx = new sql.Transaction(pool);
  await tx.begin();
  const req = new sql.Request(tx);
  await req.query(`
    -- dry: insert 0 rows matching impossible id
    INSERT INTO dbo.PayedContinusPayment (
      PersonId, FamilyCount, SupplyLocationId, BankId, AccountNumber, Money,
      TransactionId, Date, CenterRegistrarId
    )
    SELECT TOP 0
      PersonId, FamilyCount, SupplyLocationId, BankId, AccountNumber, Money,
      TransactionId, Date, CenterRegistrarId
    FROM dbo.PayedContinusPayment_Draft WITH (NOLOCK)
    WHERE TransactionId = 10846
  `);
  await tx.rollback();
  console.log("\nempty INSERT into live OK (no trigger abort on empty)");
} catch (e) {
  console.log("\nempty INSERT FAIL", e.message);
}

// Try SELECT INTO IT like ops — DDL trigger?
try {
  await pool.request().query(`
    IF OBJECT_ID(N'IT.dbo.z_probe_10846_tmp', N'U') IS NOT NULL
      DROP TABLE IT.dbo.z_probe_10846_tmp;
    SELECT TOP 1 p.Id, p.PersonId, p.AccountNumber, p.Money
    INTO IT.dbo.z_probe_10846_tmp
    FROM dbo.PayedContinusPayment_Draft AS p WITH (NOLOCK)
    WHERE p.TransactionId = 10846;
    DROP TABLE IT.dbo.z_probe_10846_tmp;
  `);
  console.log("SELECT INTO IT.dbo OK");
} catch (e) {
  console.log("SELECT INTO IT.dbo FAIL", e.message);
}

await pool.close();
