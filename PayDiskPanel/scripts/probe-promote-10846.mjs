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
  requestTimeout: 180000,
}).connect();

async function q(label, text) {
  try {
    const rs = await pool.request().query(text);
    console.log("\nOK", label, rs.recordset?.slice?.(0, 5) ?? rs.rowsAffected);
    return rs;
  } catch (e) {
    console.log("\nFAIL", label, e.message);
    if (e.precedingErrors) {
      for (const pe of e.precedingErrors) console.log("  preceding:", pe.message);
    }
    return null;
  }
}

await q(
  "OBJECT_ID tables",
  `SELECT
     OBJECT_ID(N'dbo.PayedContinusPayment') AS live,
     OBJECT_ID(N'dbo.PayedContinusPayment_Draft') AS draft,
     OBJECT_ID(N'dbo.PromoteMostamariDraft') AS promote_obj,
     OBJECT_ID(N'dbo.trg_PayedContinusPayment', N'TR') AS trg_guess`,
);

await q(
  "triggers on Payed*",
  `SELECT name, OBJECT_NAME(parent_id) tbl, is_disabled, is_instead_of_trigger
   FROM sys.triggers
   WHERE OBJECT_NAME(parent_id) LIKE N'Payed%'
      OR name LIKE N'%Payed%'
      OR name LIKE N'%Promote%'
      OR name LIKE N'%Draft%'`,
);

await q(
  "db triggers",
  `SELECT name, is_disabled FROM sys.triggers WHERE parent_class_desc = 'DATABASE'`,
);

await q(
  "PromoteMostamariDraft exists",
  `SELECT OBJECT_DEFINITION(OBJECT_ID(N'dbo.PromoteMostamariDraft')) AS def`,
);

const defRs = await pool.request().query(`
  SELECT OBJECT_DEFINITION(OBJECT_ID(N'dbo.PromoteMostamariDraft')) AS def
`);
const def = String(defRs.recordset[0]?.def || "");
console.log("\nPromoteMostamariDraft length", def.length);
console.log(def.slice(0, 2500));
if (/ROLLBACK|TRIGGER|RAISERROR|THROW/i.test(def)) {
  console.log("\nSP mentions:", {
    ROLLBACK: /ROLLBACK/i.test(def),
    TRIGGER: /TRIGGER/i.test(def),
    RAISERROR: /RAISERROR/i.test(def),
    THROW: /\bTHROW\b/i.test(def),
  });
}

// Small promote simulation: copy 1 draft row into live inside a txn, then rollback
await q(
  "sim 1-row promote",
  `
BEGIN TRY
  BEGIN TRAN;
  INSERT INTO dbo.PayedContinusPayment (
    PersonId, FamilyCount, SupplyLocationId, BankId, AccountNumber, Money,
    TransactionId, Date, CenterRegistrarId, ContinusPaymentId, EndDate,
    AcceptorUserId, IsActive, RegistrationReasonId, IntroducerId,
    ReceiverNID, ReceiverTitle, StartDate, RegistrarUserId, RegistrationDate
  )
  SELECT TOP 1
    PersonId, FamilyCount, SupplyLocationId, BankId, AccountNumber, Money,
    TransactionId, Date, CenterRegistrarId, ContinusPaymentId, EndDate,
    AcceptorUserId, IsActive, RegistrationReasonId, IntroducerId,
    ReceiverNID, ReceiverTitle, StartDate, RegistrarUserId, RegistrationDate
  FROM dbo.PayedContinusPayment_Draft WITH (NOLOCK)
  WHERE TransactionId = 10846
    AND NOT EXISTS (
      SELECT 1 FROM dbo.PayedContinusPayment x WITH (NOLOCK)
      WHERE x.TransactionId = 10846 AND x.PersonId = PayedContinusPayment_Draft.PersonId
        AND LTRIM(RTRIM(x.AccountNumber)) = LTRIM(RTRIM(PayedContinusPayment_Draft.AccountNumber))
    );
  SELECT @@ROWCOUNT AS inserted;
  ROLLBACK TRAN;
END TRY
BEGIN CATCH
  IF @@TRANCOUNT > 0 ROLLBACK TRAN;
  SELECT ERROR_NUMBER() AS err, ERROR_MESSAGE() AS msg, ERROR_PROCEDURE() AS procname;
END CATCH
`,
);

// Ky update alone
await q(
  "sim Ky update",
  `
BEGIN TRY
  BEGIN TRAN;
  UPDATE dbo.PayedTransaction
  SET Description = Description
  WHERE Id = 10846;
  SELECT @@ROWCOUNT AS updated;
  ROLLBACK TRAN;
END TRY
BEGIN CATCH
  IF @@TRANCOUNT > 0 ROLLBACK TRAN;
  SELECT ERROR_NUMBER() AS err, ERROR_MESSAGE() AS msg;
END CATCH
`,
);

await pool.close();
