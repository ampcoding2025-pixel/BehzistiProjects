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
  requestTimeout: 300000,
}).connect();

async function tryCatch(label, text) {
  try {
    const rs = await pool.request().query(text);
    console.log("OK", label, rs.recordset?.[0] || rs.rowsAffected);
  } catch (e) {
    console.log("FAIL", label, e.message);
    if (e.precedingErrors)
      for (const pe of e.precedingErrors) console.log("  ", pe.message);
  }
}

// All triggers visible to this login
const all = await pool.request().query(`
  SELECT COUNT(*) AS cnt FROM sys.triggers
`);
console.log("sys.triggers count", all.recordset[0]);

const objs = await pool.request().query(`
  SELECT TOP 50 o.name, o.type_desc, OBJECT_NAME(o.parent_object_id) parent
  FROM sys.objects o
  WHERE o.type = 'TR'
  ORDER BY o.name
`);
console.log("TR objects", objs.recordset);

// Columns of live pay table
const cols = await pool.request().query(`
  SELECT c.name, t.name AS typ
  FROM sys.columns c
  JOIN sys.types t ON c.user_type_id = t.user_type_id
  WHERE c.object_id = OBJECT_ID(N'dbo.PayedContinusPayment')
  ORDER BY c.column_id
`);
console.log("PayedContinusPayment cols", cols.recordset.map((r) => r.name).join(", "));

// 1-row promote with ONLY columns the SP uses
await tryCatch(
  "1-row promote core cols",
  `
BEGIN TRY
  BEGIN TRAN;
  INSERT INTO dbo.PayedContinusPayment WITH (TABLOCK) (
    PersonId, FamilyCount, SupplyLocationId, BankId, AccountNumber,
    Money, TransactionId, Date, CenterRegistrarId
  )
  SELECT TOP 1
    PersonId, FamilyCount, SupplyLocationId, BankId, AccountNumber,
    Money, TransactionId, Date, CenterRegistrarId
  FROM dbo.PayedContinusPayment_Draft WITH (NOLOCK)
  WHERE TransactionId = 10846;
  SELECT @@ROWCOUNT AS inserted;
  ROLLBACK TRAN;
END TRY
BEGIN CATCH
  IF @@TRANCOUNT > 0 ROLLBACK TRAN;
  SELECT ERROR_NUMBER() AS errn, ERROR_MESSAGE() AS msg, ERROR_PROCEDURE() AS procname;
END CATCH
`,
);

// Ky/Year update like approve (rollback)
await tryCatch(
  "Ky Year update",
  `
BEGIN TRY
  BEGIN TRAN;
  UPDATE dbo.PayedTransaction
  SET Ky = N'Mst_PARASTARI',
      Year = N'140509',
      AcceptorUserId = 324802,
      AcceptanceDateTime = ISNULL(RegistrationDate, GETDATE())
  WHERE Id = 10846;
  SELECT Ky, Year, AcceptorUserId FROM dbo.PayedTransaction WHERE Id = 10846;
  ROLLBACK TRAN;
END TRY
BEGIN CATCH
  IF @@TRANCOUNT > 0 ROLLBACK TRAN;
  SELECT ERROR_NUMBER() AS errn, ERROR_MESSAGE() AS msg, ERROR_PROCEDURE() AS procname;
END CATCH
`,
);

// Check if Description already has promote error
const hdr = await pool.request().query(`
  SELECT Id, Ky, Year, Description FROM dbo.PayedTransaction WITH (NOLOCK) WHERE Id = 10846
`);
console.log("header now", hdr.recordset[0]);

await pool.close();
