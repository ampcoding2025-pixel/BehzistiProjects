/**
 * Redeploy faster PromoteMostamariDraft on prod/lab:
 * - shorter open transaction (Description after COMMIT)
 * - TABLOCK insert + MAXDOP
 * - SyncIt still optional (default 0)
 * - keeps draft rows for compare
 *
 * Usage: node scripts/redeploy-promote-fast-prod.mjs
 */
import { createRequire } from "module";
import { loadEnvLocal } from "./_load-env-local.mjs";

const require = createRequire(process.cwd() + "/package.json");
const env = loadEnvLocal(import.meta.url);
const sql = require("mssql");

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

const dropSql = `
IF OBJECT_ID(N'dbo.PromoteMostamariDraft', N'P') IS NOT NULL
  DROP PROCEDURE dbo.PromoteMostamariDraft;
`;

const createSql = `
CREATE PROCEDURE dbo.PromoteMostamariDraft
  @TrId bigint,
  @SyncIt bit = 0
AS
BEGIN
  SET NOCOUNT ON;
  SET XACT_ABORT ON;

  IF NOT EXISTS (
    SELECT 1 FROM dbo.PayedContinusPayment_Draft WITH (NOLOCK)
    WHERE TransactionId = @TrId
  )
  BEGIN
    RAISERROR(N'پیش‌نویس خالی است — ابتدا محاسبه پیش‌نویس را اجرا کنید', 16, 1);
    RETURN;
  END;

  DECLARE @cnt bigint = 0;

  BEGIN TRY
    BEGIN TRAN;

    /* Skip DELETE when live empty — common first-approve path. */
    IF EXISTS (
      SELECT 1 FROM dbo.PayedContinusPayment WITH (NOLOCK)
      WHERE TransactionId = @TrId
    )
      DELETE FROM dbo.PayedContinusPayment WHERE TransactionId = @TrId;

    /* TABLOCK helps minimal logging when recovery allows; MAXDOP parallelizes insert. */
    INSERT INTO dbo.PayedContinusPayment WITH (TABLOCK) (
      PersonId, FamilyCount, SupplyLocationId, BankId, AccountNumber,
      Money, TransactionId, Date, CenterRegistrarId
    )
    SELECT
      PersonId, FamilyCount, SupplyLocationId, BankId, AccountNumber,
      Money, TransactionId, Date, CenterRegistrarId
    FROM dbo.PayedContinusPayment_Draft WITH (NOLOCK)
    WHERE TransactionId = @TrId
    OPTION (MAXDOP 4);

    SET @cnt = @@ROWCOUNT;

    /* Optional IT sync — prefer _New; off by default (app does bg sync). */
    IF @SyncIt = 1
       AND (
         OBJECT_ID(N'IT.dbo.tbl_PayedContinusPayment_ReceiverNID_New', N'U') IS NOT NULL
         OR OBJECT_ID(N'IT.dbo.tbl_PayedContinusPayment_ReceiverNID', N'U') IS NOT NULL
       )
    BEGIN
      DECLARE @itTable nvarchar(256) =
        CASE
          WHEN OBJECT_ID(N'IT.dbo.tbl_PayedContinusPayment_ReceiverNID_New', N'U') IS NOT NULL
            THEN N'IT.dbo.tbl_PayedContinusPayment_ReceiverNID_New'
          ELSE N'IT.dbo.tbl_PayedContinusPayment_ReceiverNID'
        END;

      DECLARE @itSql nvarchar(max) = N'
        DECLARE @itSupply TABLE (SupplyLocationId bigint PRIMARY KEY);
        INSERT INTO @itSupply (SupplyLocationId) VALUES
          (1),(2),(3),(4),(9),(10),(11),(12),(13),(14),(15),(16),(17),(18),(19),(20),
          (21),(22),(23),(24),(25),(26),(27),(28),(29),(30),(31),(32),(33),(34),(35),(36),(38);
        DELETE FROM ' + @itTable + N' WHERE TransactionId = @pTrId;
        INSERT INTO ' + @itTable + N' (
          Id, PersonId, FamilyCount, SupplyLocationId, BankId, AccountNumber, Money,
          TransactionId, Date, CenterRegistrarId, ContinusPaymentId, EndDate,
          AcceptorUserId, IsActive, RegistrationReasonId, IntroducerId, ReceiverNID,
          ReceiverTitle, StartDate, RegistrarUserId, RegistrationDate
        )
        SELECT
          PCP.Id, PCP.PersonId, PCP.FamilyCount, PCP.SupplyLocationId, PCP.BankId,
          PCP.AccountNumber, PCP.Money, PCP.TransactionId, PCP.Date, PCP.CenterRegistrarId,
          CP.ContinusPaymentId, CP.EndDate, CP.AcceptorUserId, CP.IsActive,
          CP.RegistrationReasonId, CP.IntroducerId, CP.ReceiverNID, CP.ReceiverTitle,
          CP.StartDate, CP.RegistrarUserId, CP.RegistrationDate
        FROM dbo.PayedContinusPayment AS PCP WITH (NOLOCK)
        INNER JOIN dbo.ContinusPayment AS CP WITH (NOLOCK)
          ON CP.PersonId = PCP.PersonId
         AND CP.ContinusPaymentSupplyLocationId = PCP.SupplyLocationId
        INNER JOIN @itSupply AS S ON S.SupplyLocationId = PCP.SupplyLocationId
        WHERE PCP.TransactionId = @pTrId
        OPTION (MAXDOP 4);';

      EXEC sp_executesql @itSql, N'@pTrId bigint', @pTrId = @TrId;
    END

    COMMIT;

    /* After COMMIT — does not prolong the big INSERT transaction. */
    UPDATE dbo.PayedTransaction
    SET Description = N'تایید/ارتقا پیش‌نویس ='+ STR(@cnt) + N', ' + CONVERT(nvarchar(100), GETDATE())
    WHERE Id = @TrId;
  END TRY
  BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    UPDATE dbo.PayedTransaction
    SET Description = N'خطا در ارتقا پیش‌نویس: ' + LEFT(ERROR_MESSAGE(), 400)
    WHERE Id = @TrId;
    THROW;
  END CATCH;
END
`;

const writeUser = (env.PAYDISK_SQL_WRITE_USER || "").trim();
const writePassword = env.PAYDISK_SQL_WRITE_PASSWORD_B64
  ? Buffer.from(env.PAYDISK_SQL_WRITE_PASSWORD_B64, "base64").toString("utf8")
  : env.PAYDISK_SQL_WRITE_PASSWORD || "";
const user = writeUser || env.PAYDISK_SQL_USER;
const password = writeUser ? writePassword : sqlPassword();
if (!user || !password) {
  console.error("Need PAYDISK_SQL_WRITE_USER (+ B64 password) or PAYDISK_SQL_USER");
  process.exit(1);
}

const pool = await sql.connect({
  server: env.PAYDISK_SQL_HOST || "10.1.0.155",
  port: Number(env.PAYDISK_SQL_PORT || 1433),
  database: env.PAYDISK_SQL_PROD_DATABASE || "DB_Mostamary",
  user,
  password,
  options: {
    encrypt: writeUser ? false : env.PAYDISK_SQL_PROD_ENCRYPT === "true",
    trustServerCertificate: true,
  },
  requestTimeout: 120000,
});

console.log(`Dropping dbo.PromoteMostamariDraft as ${user}…`);
await pool.request().batch(dropSql);
console.log("Creating faster dbo.PromoteMostamariDraft…");
await pool.request().batch(createSql);
const check = await pool.request().query(`
  SELECT OBJECT_ID(N'dbo.PromoteMostamariDraft', N'P') AS oid
`);
if (!check.recordset[0]?.oid) {
  console.error("FATAL: PromoteMostamariDraft missing after deploy");
  process.exit(1);
}
console.log("OK — PromoteMostamariDraft redeployed, oid=", check.recordset[0].oid);
await pool.close();
