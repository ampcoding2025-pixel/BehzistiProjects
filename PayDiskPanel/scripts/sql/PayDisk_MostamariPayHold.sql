-- Optional: run as dbo/admin on DB_Mostamary when app login lacks CREATE TABLE.
-- Until then the app stores holds in data/mostamari-pay-holds.json.
IF OBJECT_ID(N'dbo.PayDisk_MostamariPayHold', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.PayDisk_MostamariPayHold (
    Id bigint IDENTITY(1,1) NOT NULL PRIMARY KEY,
    TransactionId int NOT NULL,
    PersonId bigint NOT NULL,
    SupplyLocationId int NULL,
    AccountNumber nvarchar(50) NOT NULL
      CONSTRAINT DF_PayDisk_MstHold_Acc DEFAULT (N''),
    NID nvarchar(20) NULL,
    FirstName nvarchar(100) NULL,
    LastName nvarchar(100) NULL,
    Money decimal(18,0) NULL,
    Reason nvarchar(400) NULL,
    Status nvarchar(20) NOT NULL
      CONSTRAINT DF_PayDisk_MstHold_Status DEFAULT (N'pending'),
    HeldAt datetime2 NOT NULL
      CONSTRAINT DF_PayDisk_MstHold_HeldAt DEFAULT (SYSUTCDATETIME()),
    HeldBy nvarchar(100) NULL,
    Notes nvarchar(500) NULL,
    RowKey nvarchar(40) NOT NULL,
    CONSTRAINT UQ_PayDisk_MostamariPayHold UNIQUE (TransactionId, RowKey)
  );
  CREATE INDEX IX_PayDisk_MostamariPayHold_TrStatus
    ON dbo.PayDisk_MostamariPayHold (TransactionId, Status);
  CREATE INDEX IX_PayDisk_MostamariPayHold_Person
    ON dbo.PayDisk_MostamariPayHold (TransactionId, PersonId, AccountNumber, Status);
END
GO
