/*
  PayDiskPanel application database (NOT AmarDB / DB_Mostamary ops data).
  Host: lab SQL 10.0.28.10 (Windows auth) — created by app bootstrap.

  Stores panel-owned state: pay holds / returns, audit, future app tables.
*/
USE [master];
GO
IF DB_ID(N'PayDiskPanel') IS NULL
BEGIN
  CREATE DATABASE [PayDiskPanel];
END
GO

USE [PayDiskPanel];
GO

IF OBJECT_ID(N'dbo.AppSchemaVersion', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.AppSchemaVersion (
    Id int NOT NULL CONSTRAINT PK_AppSchemaVersion PRIMARY KEY,
    Version int NOT NULL,
    AppliedAt datetime2 NOT NULL
      CONSTRAINT DF_AppSchemaVersion_AppliedAt DEFAULT (SYSUTCDATETIME()),
    Note nvarchar(400) NULL
  );
END
GO

IF OBJECT_ID(N'dbo.MostamariPayHold', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.MostamariPayHold (
    Id bigint IDENTITY(1,1) NOT NULL
      CONSTRAINT PK_MostamariPayHold PRIMARY KEY,
    TransactionId int NOT NULL,
    PersonId bigint NOT NULL,
    SupplyLocationId int NULL,
    AccountNumber nvarchar(50) NOT NULL
      CONSTRAINT DF_MostamariPayHold_Acc DEFAULT (N''),
    NID nvarchar(20) NULL,
    FirstName nvarchar(100) NULL,
    LastName nvarchar(100) NULL,
    Money decimal(18,0) NULL,
    Reason nvarchar(400) NULL,
    Status nvarchar(20) NOT NULL
      CONSTRAINT DF_MostamariPayHold_Status DEFAULT (N'pending'),
    HeldAt datetime2 NOT NULL
      CONSTRAINT DF_MostamariPayHold_HeldAt DEFAULT (SYSUTCDATETIME()),
    HeldBy nvarchar(100) NULL,
    Notes nvarchar(500) NULL,
    RowKey nvarchar(40) NOT NULL,
    CONSTRAINT UQ_MostamariPayHold_RowKey UNIQUE (RowKey)
  );
  CREATE UNIQUE INDEX UQ_MostamariPayHold_Pending
    ON dbo.MostamariPayHold (TransactionId, PersonId, AccountNumber)
    WHERE Status = N'pending';
  CREATE INDEX IX_MostamariPayHold_TrStatus
    ON dbo.MostamariPayHold (TransactionId, Status);
  CREATE INDEX IX_MostamariPayHold_Person
    ON dbo.MostamariPayHold (TransactionId, PersonId, AccountNumber);
END
GO

IF OBJECT_ID(N'dbo.AppAuditLog', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.AppAuditLog (
    Id bigint IDENTITY(1,1) NOT NULL
      CONSTRAINT PK_AppAuditLog PRIMARY KEY,
    At datetime2 NOT NULL
      CONSTRAINT DF_AppAuditLog_At DEFAULT (SYSUTCDATETIME()),
    Actor nvarchar(100) NULL,
    Action nvarchar(80) NOT NULL,
    Entity nvarchar(80) NULL,
    EntityId nvarchar(80) NULL,
    Detail nvarchar(max) NULL
  );
  CREATE INDEX IX_AppAuditLog_At ON dbo.AppAuditLog (At DESC);
END
GO

/* v2 — panel users, access, secrets, login audit (also applied by app ensurePanelAuthSchema) */
IF OBJECT_ID(N'dbo.PanelUser', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.PanelUser (
    Id int IDENTITY(1,1) NOT NULL CONSTRAINT PK_PanelUser PRIMARY KEY,
    Username nvarchar(100) NOT NULL,
    DisplayName nvarchar(200) NOT NULL,
    Role nvarchar(30) NOT NULL,
    AuthMode nvarchar(20) NOT NULL CONSTRAINT DF_PanelUser_AuthMode DEFAULT (N'hq_db'),
    PasswordHash nvarchar(200) NULL,
    PasswordEnc nvarchar(max) NULL,
    HqUserId nvarchar(100) NULL,
    LocalBypass bit NOT NULL CONSTRAINT DF_PanelUser_LocalBypass DEFAULT (0),
    IsEnabled bit NOT NULL CONSTRAINT DF_PanelUser_IsEnabled DEFAULT (1),
    CanCreate bit NOT NULL CONSTRAINT DF_PanelUser_CanCreate DEFAULT (1),
    CanApprove bit NOT NULL CONSTRAINT DF_PanelUser_CanApprove DEFAULT (1),
    CreatedAt datetime2 NOT NULL CONSTRAINT DF_PanelUser_CreatedAt DEFAULT (SYSUTCDATETIME()),
    UpdatedAt datetime2 NOT NULL CONSTRAINT DF_PanelUser_UpdatedAt DEFAULT (SYSUTCDATETIME()),
    CONSTRAINT UQ_PanelUser_Username UNIQUE (Username)
  );
END
GO

IF OBJECT_ID(N'dbo.PanelUserTypeGrant', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.PanelUserTypeGrant (
    Id bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_PanelUserTypeGrant PRIMARY KEY,
    Username nvarchar(100) NOT NULL,
    Family nvarchar(20) NOT NULL,
    TypeId nvarchar(50) NOT NULL,
    Label nvarchar(200) NULL,
    CONSTRAINT UQ_PanelUserTypeGrant UNIQUE (Username, Family, TypeId)
  );
END
GO

IF OBJECT_ID(N'dbo.AppSetting', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.AppSetting (
    [Key] nvarchar(80) NOT NULL CONSTRAINT PK_AppSetting PRIMARY KEY,
    ValueJson nvarchar(max) NOT NULL,
    UpdatedAt datetime2 NOT NULL CONSTRAINT DF_AppSetting_UpdatedAt DEFAULT (SYSUTCDATETIME()),
    UpdatedBy nvarchar(100) NULL
  );
END
GO

IF OBJECT_ID(N'dbo.AppSecret', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.AppSecret (
    [Key] nvarchar(80) NOT NULL CONSTRAINT PK_AppSecret PRIMARY KEY,
    Ciphertext nvarchar(max) NOT NULL,
    UpdatedAt datetime2 NOT NULL CONSTRAINT DF_AppSecret_UpdatedAt DEFAULT (SYSUTCDATETIME()),
    UpdatedBy nvarchar(100) NULL,
    Note nvarchar(200) NULL
  );
END
GO

IF OBJECT_ID(N'dbo.AppLoginEvent', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.AppLoginEvent (
    Id bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_AppLoginEvent PRIMARY KEY,
    At datetime2 NOT NULL CONSTRAINT DF_AppLoginEvent_At DEFAULT (SYSUTCDATETIME()),
    Username nvarchar(100) NULL,
    Outcome nvarchar(30) NOT NULL,
    IpAddress nvarchar(45) NULL,
    UserAgent nvarchar(500) NULL,
    DeviceFamily nvarchar(80) NULL,
    OsFamily nvarchar(80) NULL,
    BrowserFamily nvarchar(80) NULL,
    Detail nvarchar(max) NULL
  );
  CREATE INDEX IX_AppLoginEvent_At ON dbo.AppLoginEvent (At DESC);
END
GO

/* v3 — center snapshots for change report (also ensured by app at runtime) */
IF OBJECT_ID(N'dbo.CenterSnapshot', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.CenterSnapshot (
    Id bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_CenterSnapshot PRIMARY KEY,
    Version int NOT NULL CONSTRAINT DF_CenterSnapshot_Version DEFAULT (1),
    TakenAt datetime2 NOT NULL CONSTRAINT DF_CenterSnapshot_TakenAt DEFAULT (SYSUTCDATETIME()),
    SourceHost nvarchar(100) NOT NULL,
    SourceDatabase nvarchar(100) NOT NULL,
    SourceTarget nvarchar(30) NULL,
    TakenBy nvarchar(100) NULL,
    [RowCount] int NOT NULL,
    Note nvarchar(400) NULL
  );
  CREATE INDEX IX_CenterSnapshot_TakenAt ON dbo.CenterSnapshot (TakenAt DESC);
  CREATE UNIQUE INDEX UX_CenterSnapshot_Version ON dbo.CenterSnapshot (Version);
END
GO

/* v4 — version numbers on existing center snapshots */
IF OBJECT_ID(N'dbo.CenterSnapshot', N'U') IS NOT NULL
  AND COL_LENGTH(N'dbo.CenterSnapshot', N'Version') IS NULL
BEGIN
  ALTER TABLE dbo.CenterSnapshot ADD Version int NULL;
END
GO

IF OBJECT_ID(N'dbo.CenterSnapshot', N'U') IS NOT NULL
  AND COL_LENGTH(N'dbo.CenterSnapshot', N'Version') IS NOT NULL
BEGIN
  ;WITH numbered AS (
    SELECT Id, ROW_NUMBER() OVER (ORDER BY TakenAt ASC, Id ASC) AS V
    FROM dbo.CenterSnapshot
  )
  UPDATE s SET Version = n.V
  FROM dbo.CenterSnapshot AS s
  INNER JOIN numbered AS n ON n.Id = s.Id
  WHERE s.Version IS NULL;

  IF EXISTS (
    SELECT 1 FROM sys.columns
    WHERE object_id = OBJECT_ID(N'dbo.CenterSnapshot')
      AND name = N'Version' AND is_nullable = 1
  )
    ALTER TABLE dbo.CenterSnapshot ALTER COLUMN Version int NOT NULL;

  IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'UX_CenterSnapshot_Version'
      AND object_id = OBJECT_ID(N'dbo.CenterSnapshot')
  )
    CREATE UNIQUE INDEX UX_CenterSnapshot_Version ON dbo.CenterSnapshot (Version);
END
GO

IF OBJECT_ID(N'dbo.CenterSnapshotRow', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.CenterSnapshotRow (
    SnapshotId bigint NOT NULL,
    CenterId bigint NOT NULL,
    PayloadJson nvarchar(max) NOT NULL,
    CONSTRAINT PK_CenterSnapshotRow PRIMARY KEY (SnapshotId, CenterId),
    CONSTRAINT FK_CenterSnapshotRow_Snap FOREIGN KEY (SnapshotId)
      REFERENCES dbo.CenterSnapshot (Id) ON DELETE CASCADE
  );
END
GO

MERGE dbo.AppSchemaVersion AS t
USING (SELECT 1 AS Id, 4 AS Version, N'v4: center snapshot version control' AS Note) AS s
  ON t.Id = s.Id
WHEN MATCHED THEN
  UPDATE SET Version = s.Version, AppliedAt = SYSUTCDATETIME(), Note = s.Note
WHEN NOT MATCHED THEN
  INSERT (Id, Version, Note) VALUES (s.Id, s.Version, s.Note);
GO
