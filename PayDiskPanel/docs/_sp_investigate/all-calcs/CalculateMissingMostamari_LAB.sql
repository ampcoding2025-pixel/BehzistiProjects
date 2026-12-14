/*
  Safe ADD for missing mostamari panel types (existing prod live SPs mirrored on lab + Drafts).
  ContinusPaymentSupplyLocation:
    39 = ماده ۲۷          → CalculateMade27
    41 = لوازم بهداشتی    → CalculateLavazembehdashti
    43 = حق پرستاری حسی/چندگانه → CalculateHaghParastariHessi
    54 = حق پرستاری اتیسم → CalculateHaghParastariOtism
  Live bodies match prod (Money as-is; Made27 joins Person IsDead=0).
  Does not change CalculateTransaction / HaghParastari(37) / Family / Emdad / Negahdari.
*/
USE [DB_Mostamary];
GO

/* ========== LIVE (lab sync / idempotent recreate) ========== */

IF OBJECT_ID(N'dbo.CalculateMade27', N'P') IS NOT NULL
  DROP PROCEDURE dbo.CalculateMade27;
GO
CREATE PROCEDURE [dbo].[CalculateMade27]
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
    INNER JOIN dbo.Person AS Person WITH (NOLOCK) ON Person.ID = P.PersonId
    WHERE P.ContinusPaymentSupplyLocationId = 39
      AND Person.IsDead = 0;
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

IF OBJECT_ID(N'dbo.CalculateLavazembehdashti', N'P') IS NOT NULL
  DROP PROCEDURE dbo.CalculateLavazembehdashti;
GO
CREATE PROCEDURE [dbo].[CalculateLavazembehdashti]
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
    WHERE P.ContinusPaymentSupplyLocationId = 41;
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

IF OBJECT_ID(N'dbo.CalculateHaghParastariHessi', N'P') IS NOT NULL
  DROP PROCEDURE dbo.CalculateHaghParastariHessi;
GO
CREATE PROCEDURE [dbo].[CalculateHaghParastariHessi]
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
    WHERE P.ContinusPaymentSupplyLocationId = 43;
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

IF OBJECT_ID(N'dbo.CalculateHaghParastariOtism', N'P') IS NOT NULL
  DROP PROCEDURE dbo.CalculateHaghParastariOtism;
GO
CREATE PROCEDURE [dbo].[CalculateHaghParastariOtism]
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
    WHERE P.ContinusPaymentSupplyLocationId = 54;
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

/* ========== DRAFT (preview tables; safe on lab + prod) ========== */

IF OBJECT_ID(N'dbo.CalculateMade27_Draft', N'P') IS NOT NULL
  DROP PROCEDURE dbo.CalculateMade27_Draft;
GO
CREATE PROCEDURE [dbo].[CalculateMade27_Draft]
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
    SELECT P.PersonId, P.FamilyCount, P.ContinusPaymentSupplyLocationId, P.BankId,
           P.AccountNumber, P.Money, @TrId, GETDATE(), P.CenterId
    FROM dbo.ContinusPayment AS P WITH (NOLOCK)
    INNER JOIN dbo.Person AS Person WITH (NOLOCK) ON Person.ID = P.PersonId
    WHERE P.ContinusPaymentSupplyLocationId = 39
      AND Person.IsDead = 0;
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

IF OBJECT_ID(N'dbo.CalculateLavazembehdashti_Draft', N'P') IS NOT NULL
  DROP PROCEDURE dbo.CalculateLavazembehdashti_Draft;
GO
CREATE PROCEDURE [dbo].[CalculateLavazembehdashti_Draft]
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
    WHERE ContinusPaymentSupplyLocationId = 41;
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

IF OBJECT_ID(N'dbo.CalculateHaghParastariHessi_Draft', N'P') IS NOT NULL
  DROP PROCEDURE dbo.CalculateHaghParastariHessi_Draft;
GO
CREATE PROCEDURE [dbo].[CalculateHaghParastariHessi_Draft]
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
    WHERE ContinusPaymentSupplyLocationId = 43;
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

IF OBJECT_ID(N'dbo.CalculateHaghParastariOtism_Draft', N'P') IS NOT NULL
  DROP PROCEDURE dbo.CalculateHaghParastariOtism_Draft;
GO
CREATE PROCEDURE [dbo].[CalculateHaghParastariOtism_Draft]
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
    WHERE ContinusPaymentSupplyLocationId = 54;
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
