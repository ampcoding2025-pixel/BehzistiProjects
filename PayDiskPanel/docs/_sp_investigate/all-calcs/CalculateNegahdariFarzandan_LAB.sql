/*
  Safe NEW procs only. ContinusPaymentSupplyLocation:
    51 = نگهداری فرزندان — پدر/مادر زیستی
    52 = نگهداری فرزندان — جد پدری
    53 = نگهداری فرزندان — خانواده جایگزین / فرزندان مستقل
  Pattern = CalculateEmdad. Does not alter existing SPs.
  Compatible with older SQL Server (DROP + CREATE, not CREATE OR ALTER).
*/
USE [DB_Mostamary];
GO

IF OBJECT_ID(N'dbo.CalculateNegahdariBio', N'P') IS NOT NULL
  DROP PROCEDURE dbo.CalculateNegahdariBio;
GO
CREATE PROCEDURE [dbo].[CalculateNegahdariBio]
  @TrId bigint
AS
BEGIN
  SET NOCOUNT ON;
  UPDATE dbo.PayedTransaction SET Description = N'در حال محاسبه....' WHERE Id = @TrId;
  BEGIN TRY
    DELETE FROM dbo.PayedContinusPayment WHERE TransactionId = @TrId;
    INSERT INTO dbo.PayedContinusPayment (
      PersonId, FamilyCount, SupplyLocationId, BankId, AccountNumber,
      Money, TransactionId, Date, CenterRegistrarId
    )
    SELECT
      P.PersonId, P.FamilyCount, P.ContinusPaymentSupplyLocationId, P.BankId,
      P.AccountNumber, P.Money, @TrId, GETDATE(), P.CenterId
    FROM dbo.ContinusPayment AS P WITH (NOLOCK)
    WHERE P.ContinusPaymentSupplyLocationId = 51;
  END TRY
  BEGIN CATCH
    UPDATE dbo.PayedTransaction
    SET Description = N'خطا در محاسبه: ' + LEFT(ERROR_MESSAGE(), 400)
    WHERE Id = @TrId;
    THROW;
  END CATCH;
  DECLARE @cnt bigint = (
    SELECT COUNT_BIG(*) FROM dbo.PayedContinusPayment WITH (NOLOCK)
    WHERE TransactionId = @TrId
  );
  UPDATE dbo.PayedTransaction
  SET Description =
    N'تعداد رکورد های محاسبه شده =' + STR(@cnt) +
    N', تاریخ محاسبه ' + CONVERT(nvarchar(100), GETDATE())
  WHERE Id = @TrId;
END
GO

IF OBJECT_ID(N'dbo.CalculateNegahdariJad', N'P') IS NOT NULL
  DROP PROCEDURE dbo.CalculateNegahdariJad;
GO
CREATE PROCEDURE [dbo].[CalculateNegahdariJad]
  @TrId bigint
AS
BEGIN
  SET NOCOUNT ON;
  UPDATE dbo.PayedTransaction SET Description = N'در حال محاسبه....' WHERE Id = @TrId;
  BEGIN TRY
    DELETE FROM dbo.PayedContinusPayment WHERE TransactionId = @TrId;
    INSERT INTO dbo.PayedContinusPayment (
      PersonId, FamilyCount, SupplyLocationId, BankId, AccountNumber,
      Money, TransactionId, Date, CenterRegistrarId
    )
    SELECT
      P.PersonId, P.FamilyCount, P.ContinusPaymentSupplyLocationId, P.BankId,
      P.AccountNumber, P.Money, @TrId, GETDATE(), P.CenterId
    FROM dbo.ContinusPayment AS P WITH (NOLOCK)
    WHERE P.ContinusPaymentSupplyLocationId = 52;
  END TRY
  BEGIN CATCH
    UPDATE dbo.PayedTransaction
    SET Description = N'خطا در محاسبه: ' + LEFT(ERROR_MESSAGE(), 400)
    WHERE Id = @TrId;
    THROW;
  END CATCH;
  DECLARE @cnt bigint = (
    SELECT COUNT_BIG(*) FROM dbo.PayedContinusPayment WITH (NOLOCK)
    WHERE TransactionId = @TrId
  );
  UPDATE dbo.PayedTransaction
  SET Description =
    N'تعداد رکورد های محاسبه شده =' + STR(@cnt) +
    N', تاریخ محاسبه ' + CONVERT(nvarchar(100), GETDATE())
  WHERE Id = @TrId;
END
GO

IF OBJECT_ID(N'dbo.CalculateNegahdariJaygozin', N'P') IS NOT NULL
  DROP PROCEDURE dbo.CalculateNegahdariJaygozin;
GO
CREATE PROCEDURE [dbo].[CalculateNegahdariJaygozin]
  @TrId bigint
AS
BEGIN
  SET NOCOUNT ON;
  UPDATE dbo.PayedTransaction SET Description = N'در حال محاسبه....' WHERE Id = @TrId;
  BEGIN TRY
    DELETE FROM dbo.PayedContinusPayment WHERE TransactionId = @TrId;
    INSERT INTO dbo.PayedContinusPayment (
      PersonId, FamilyCount, SupplyLocationId, BankId, AccountNumber,
      Money, TransactionId, Date, CenterRegistrarId
    )
    SELECT
      P.PersonId, P.FamilyCount, P.ContinusPaymentSupplyLocationId, P.BankId,
      P.AccountNumber, P.Money, @TrId, GETDATE(), P.CenterId
    FROM dbo.ContinusPayment AS P WITH (NOLOCK)
    WHERE P.ContinusPaymentSupplyLocationId = 53;
  END TRY
  BEGIN CATCH
    UPDATE dbo.PayedTransaction
    SET Description = N'خطا در محاسبه: ' + LEFT(ERROR_MESSAGE(), 400)
    WHERE Id = @TrId;
    THROW;
  END CATCH;
  DECLARE @cnt bigint = (
    SELECT COUNT_BIG(*) FROM dbo.PayedContinusPayment WITH (NOLOCK)
    WHERE TransactionId = @TrId
  );
  UPDATE dbo.PayedTransaction
  SET Description =
    N'تعداد رکورد های محاسبه شده =' + STR(@cnt) +
    N', تاریخ محاسبه ' + CONVERT(nvarchar(100), GETDATE())
  WHERE Id = @TrId;
END
GO

IF OBJECT_ID(N'dbo.CalculateNegahdariBio_Draft', N'P') IS NOT NULL
  DROP PROCEDURE dbo.CalculateNegahdariBio_Draft;
GO
CREATE PROCEDURE [dbo].[CalculateNegahdariBio_Draft]
  @TrId bigint
AS
BEGIN
  SET NOCOUNT ON;
  UPDATE dbo.PayedTransaction SET Description = N'پیش‌نویس محاسبه…' WHERE Id = @TrId;
  BEGIN TRY
    IF EXISTS (SELECT 1 FROM dbo.PayedContinusPayment_Draft WITH (NOLOCK) WHERE TransactionId = @TrId)
      DELETE FROM dbo.PayedContinusPayment_Draft WHERE TransactionId = @TrId;
    INSERT INTO dbo.PayedContinusPayment_Draft WITH (TABLOCK) (
      PersonId, FamilyCount, SupplyLocationId, BankId, AccountNumber,
      Money, TransactionId, Date, CenterRegistrarId
    )
    SELECT PersonId, FamilyCount, ContinusPaymentSupplyLocationId, BankId, AccountNumber,
           Money, @TrId, GETDATE(), CenterId
    FROM dbo.ContinusPayment WITH (NOLOCK)
    WHERE ContinusPaymentSupplyLocationId = 51;
    DECLARE @cnt bigint = @@ROWCOUNT;
    UPDATE dbo.PayedTransaction
    SET Description = N'پیش‌نویس آماده ='+ STR(@cnt) + N', ' + CONVERT(nvarchar(100), GETDATE())
    WHERE Id = @TrId;
  END TRY
  BEGIN CATCH
    UPDATE dbo.PayedTransaction
    SET Description = N'خطا در پیش‌نویس: ' + LEFT(ERROR_MESSAGE(), 400)
    WHERE Id = @TrId;
    THROW;
  END CATCH;
END
GO

IF OBJECT_ID(N'dbo.CalculateNegahdariJad_Draft', N'P') IS NOT NULL
  DROP PROCEDURE dbo.CalculateNegahdariJad_Draft;
GO
CREATE PROCEDURE [dbo].[CalculateNegahdariJad_Draft]
  @TrId bigint
AS
BEGIN
  SET NOCOUNT ON;
  UPDATE dbo.PayedTransaction SET Description = N'پیش‌نویس محاسبه…' WHERE Id = @TrId;
  BEGIN TRY
    IF EXISTS (SELECT 1 FROM dbo.PayedContinusPayment_Draft WITH (NOLOCK) WHERE TransactionId = @TrId)
      DELETE FROM dbo.PayedContinusPayment_Draft WHERE TransactionId = @TrId;
    INSERT INTO dbo.PayedContinusPayment_Draft WITH (TABLOCK) (
      PersonId, FamilyCount, SupplyLocationId, BankId, AccountNumber,
      Money, TransactionId, Date, CenterRegistrarId
    )
    SELECT PersonId, FamilyCount, ContinusPaymentSupplyLocationId, BankId, AccountNumber,
           Money, @TrId, GETDATE(), CenterId
    FROM dbo.ContinusPayment WITH (NOLOCK)
    WHERE ContinusPaymentSupplyLocationId = 52;
    DECLARE @cnt bigint = @@ROWCOUNT;
    UPDATE dbo.PayedTransaction
    SET Description = N'پیش‌نویس آماده ='+ STR(@cnt) + N', ' + CONVERT(nvarchar(100), GETDATE())
    WHERE Id = @TrId;
  END TRY
  BEGIN CATCH
    UPDATE dbo.PayedTransaction
    SET Description = N'خطا در پیش‌نویس: ' + LEFT(ERROR_MESSAGE(), 400)
    WHERE Id = @TrId;
    THROW;
  END CATCH;
END
GO

IF OBJECT_ID(N'dbo.CalculateNegahdariJaygozin_Draft', N'P') IS NOT NULL
  DROP PROCEDURE dbo.CalculateNegahdariJaygozin_Draft;
GO
CREATE PROCEDURE [dbo].[CalculateNegahdariJaygozin_Draft]
  @TrId bigint
AS
BEGIN
  SET NOCOUNT ON;
  UPDATE dbo.PayedTransaction SET Description = N'پیش‌نویس محاسبه…' WHERE Id = @TrId;
  BEGIN TRY
    IF EXISTS (SELECT 1 FROM dbo.PayedContinusPayment_Draft WITH (NOLOCK) WHERE TransactionId = @TrId)
      DELETE FROM dbo.PayedContinusPayment_Draft WHERE TransactionId = @TrId;
    INSERT INTO dbo.PayedContinusPayment_Draft WITH (TABLOCK) (
      PersonId, FamilyCount, SupplyLocationId, BankId, AccountNumber,
      Money, TransactionId, Date, CenterRegistrarId
    )
    SELECT PersonId, FamilyCount, ContinusPaymentSupplyLocationId, BankId, AccountNumber,
           Money, @TrId, GETDATE(), CenterId
    FROM dbo.ContinusPayment WITH (NOLOCK)
    WHERE ContinusPaymentSupplyLocationId = 53;
    DECLARE @cnt bigint = @@ROWCOUNT;
    UPDATE dbo.PayedTransaction
    SET Description = N'پیش‌نویس آماده ='+ STR(@cnt) + N', ' + CONVERT(nvarchar(100), GETDATE())
    WHERE Id = @TrId;
  END TRY
  BEGIN CATCH
    UPDATE dbo.PayedTransaction
    SET Description = N'خطا در پیش‌نویس: ' + LEFT(ERROR_MESSAGE(), 400)
    WHERE Id = @TrId;
    THROW;
  END CATCH;
END
GO
