-- برگشتی / عدم‌پرداخت: flag on the calc row (155 DB_Mostamary) — no separate hold table.
-- IsNotPaid: 0 = will be paid, 1 = will not be paid
-- App also auto-ALTERs these when HQ writes are enabled; this script is for DBA one-shot.

DECLARE @tables TABLE (QName sysname PRIMARY KEY);
INSERT INTO @tables (QName) VALUES
  (N'dbo.PayedContinusPayment'),
  (N'dbo.PayedContinusPayment_Draft'),
  (N'dbo.PayedMakeOvers'),
  (N'dbo.PayedMakeOvers_Draft');

DECLARE @q sysname, @sql nvarchar(max);
DECLARE c CURSOR LOCAL FAST_FORWARD FOR SELECT QName FROM @tables;
OPEN c;
FETCH NEXT FROM c INTO @q;
WHILE @@FETCH_STATUS = 0
BEGIN
  IF OBJECT_ID(@q, N'U') IS NOT NULL
  BEGIN
    IF COL_LENGTH(@q, N'IsNotPaid') IS NULL
    BEGIN
      SET @sql = N'ALTER TABLE ' + @q + N' ADD IsNotPaid bit NOT NULL CONSTRAINT DF_'
        + REPLACE(REPLACE(@q, N'.', N'_'), N'dbo_', N'') + N'_IsNotPaid DEFAULT (0);';
      EXEC (@sql);
    END
    IF COL_LENGTH(@q, N'NotPaidReason') IS NULL
    BEGIN
      SET @sql = N'ALTER TABLE ' + @q + N' ADD NotPaidReason nvarchar(400) NULL;';
      EXEC (@sql);
    END
    IF COL_LENGTH(@q, N'NotPaidReviewed') IS NULL
    BEGIN
      SET @sql = N'ALTER TABLE ' + @q + N' ADD NotPaidReviewed bit NOT NULL CONSTRAINT DF_'
        + REPLACE(REPLACE(@q, N'.', N'_'), N'dbo_', N'') + N'_NotPaidReviewed DEFAULT (0);';
      EXEC (@sql);
    END
  END
  FETCH NEXT FROM c INTO @q;
END
CLOSE c;
DEALLOCATE c;
GO
