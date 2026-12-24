/**
 * Panel users, access grants, secrets, settings — persisted in PayDiskPanel app DB.
 */
import { promises as fs } from "fs";
import path from "path";
import {
  appDbEnabled,
  ensureAppSchema,
  getAppPool,
  getAppSql,
  writeAppAudit,
} from "@/lib/db/app-db";
import {
  decryptSecret,
  encryptSecret,
  hashPassword,
  verifyPassword,
} from "@/lib/auth/secret-crypto";
import {
  DEFAULT_USERS,
  normalizeLoginId,
  type AllowlistUser,
} from "@/lib/auth/default-users";
import type { UserRole } from "@/lib/types";
import type { AccessTypeRef } from "@/lib/auth/disk-types";
import type { ClientInfo } from "@/lib/auth/client-info";

export type PanelUserRow = AllowlistUser & {
  isEnabled: boolean;
  canCreate: boolean;
  canApprove: boolean;
  /** Download bank/yarane diskette (bankPrep / diskette step). */
  canDownloadDiskette: boolean;
  /** Download diskette while txn is پیش‌نویس (+ BankReturn draft). */
  canDownloadDraft: boolean;
  /** See all transactions (bypass type ACL for list/view). */
  canObserve: boolean;
  /** Cancel an unapproved yarane draft. Approved txns stay admin-only. */
  canCancel: boolean;
  source: "app-db" | "env" | "default";
};

type AccessFileShape = {
  enforced?: boolean;
  users?: Array<{
    username: string;
    dbUserId?: number | null;
    displayName?: string;
    typeRefs?: AccessTypeRef[];
    canCreate?: boolean;
    canApprove?: boolean;
    canDownloadDiskette?: boolean;
    canDownloadDraft?: boolean;
    canObserve?: boolean;
    canCancel?: boolean;
  }>;
};

let usersCache: PanelUserRow[] | null = null;
let accessEnforcedCache: boolean | null = null;
let seeded = false;

const SCHEMA_V2 = `
IF OBJECT_ID(N'dbo.PanelUser', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.PanelUser (
    Id int IDENTITY(1,1) NOT NULL CONSTRAINT PK_PanelUser PRIMARY KEY,
    Username nvarchar(100) NOT NULL,
    DisplayName nvarchar(200) NOT NULL,
    Role nvarchar(30) NOT NULL,
    AuthMode nvarchar(20) NOT NULL
      CONSTRAINT DF_PanelUser_AuthMode DEFAULT (N'hq_db'),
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
  CREATE INDEX IX_PanelUserTypeGrant_User
    ON dbo.PanelUserTypeGrant (Username);
END

IF OBJECT_ID(N'dbo.AppSetting', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.AppSetting (
    [Key] nvarchar(80) NOT NULL CONSTRAINT PK_AppSetting PRIMARY KEY,
    ValueJson nvarchar(max) NOT NULL,
    UpdatedAt datetime2 NOT NULL
      CONSTRAINT DF_AppSetting_UpdatedAt DEFAULT (SYSUTCDATETIME()),
    UpdatedBy nvarchar(100) NULL
  );
END

IF OBJECT_ID(N'dbo.AppSecret', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.AppSecret (
    [Key] nvarchar(80) NOT NULL CONSTRAINT PK_AppSecret PRIMARY KEY,
    Ciphertext nvarchar(max) NOT NULL,
    UpdatedAt datetime2 NOT NULL
      CONSTRAINT DF_AppSecret_UpdatedAt DEFAULT (SYSUTCDATETIME()),
    UpdatedBy nvarchar(100) NULL,
    Note nvarchar(200) NULL
  );
END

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
  CREATE INDEX IX_AppLoginEvent_UserAt ON dbo.AppLoginEvent (Username, At DESC);
END

MERGE dbo.AppSchemaVersion AS t
USING (SELECT 1 AS Id, 2 AS Version, N'v2: PanelUser, grants, secrets, login audit' AS Note) AS s
  ON t.Id = s.Id
WHEN MATCHED AND t.Version < 2 THEN
  UPDATE SET Version = s.Version, AppliedAt = SYSUTCDATETIME(), Note = s.Note
WHEN NOT MATCHED THEN
  INSERT (Id, Version, Note) VALUES (s.Id, s.Version, s.Note);
`;

/** v3: diskette-download-only permission (ALTER, idempotent). */
const SCHEMA_V3 = `
IF COL_LENGTH(N'dbo.PanelUser', N'CanDownloadDiskette') IS NULL
BEGIN
  ALTER TABLE dbo.PanelUser ADD
    CanDownloadDiskette bit NOT NULL
      CONSTRAINT DF_PanelUser_CanDownloadDiskette DEFAULT (1);
END

MERGE dbo.AppSchemaVersion AS t
USING (SELECT 1 AS Id, 3 AS Version, N'v3: CanDownloadDiskette' AS Note) AS s
  ON t.Id = s.Id
WHEN MATCHED AND t.Version < 3 THEN
  UPDATE SET Version = s.Version, AppliedAt = SYSUTCDATETIME(), Note = s.Note
WHEN NOT MATCHED THEN
  INSERT (Id, Version, Note) VALUES (s.Id, s.Version, s.Note);
`;

/** v4: observe-all-transactions permission (ALTER, idempotent). */
const SCHEMA_V4 = `
IF COL_LENGTH(N'dbo.PanelUser', N'CanObserve') IS NULL
BEGIN
  ALTER TABLE dbo.PanelUser ADD
    CanObserve bit NOT NULL
      CONSTRAINT DF_PanelUser_CanObserve DEFAULT (0);
END

MERGE dbo.AppSchemaVersion AS t
USING (SELECT 1 AS Id, 4 AS Version, N'v4: CanObserve' AS Note) AS s
  ON t.Id = s.Id
WHEN MATCHED AND t.Version < 4 THEN
  UPDATE SET Version = s.Version, AppliedAt = SYSUTCDATETIME(), Note = s.Note
WHEN NOT MATCHED THEN
  INSERT (Id, Version, Note) VALUES (s.Id, s.Version, s.Note);
`;

/** v5: optional department / org unit label. */
const SCHEMA_V5 = `
IF COL_LENGTH(N'dbo.PanelUser', N'Department') IS NULL
BEGIN
  ALTER TABLE dbo.PanelUser ADD
    Department nvarchar(100) NULL;
END

MERGE dbo.AppSchemaVersion AS t
USING (SELECT 1 AS Id, 5 AS Version, N'v5: Department' AS Note) AS s
  ON t.Id = s.Id
WHEN MATCHED AND t.Version < 5 THEN
  UPDATE SET Version = s.Version, AppliedAt = SYSUTCDATETIME(), Note = s.Note
WHEN NOT MATCHED THEN
  INSERT (Id, Version, Note) VALUES (s.Id, s.Version, s.Note);
`;

/** v6: download BankReturn / برگشتی draft file. */
const SCHEMA_V6 = `
IF COL_LENGTH(N'dbo.PanelUser', N'CanDownloadDraft') IS NULL
BEGIN
  ALTER TABLE dbo.PanelUser ADD
    CanDownloadDraft bit NOT NULL
      CONSTRAINT DF_PanelUser_CanDownloadDraft DEFAULT (0);
END

MERGE dbo.AppSchemaVersion AS t
USING (SELECT 1 AS Id, 6 AS Version, N'v6: CanDownloadDraft' AS Note) AS s
  ON t.Id = s.Id
WHEN MATCHED AND t.Version < 6 THEN
  UPDATE SET Version = s.Version, AppliedAt = SYSUTCDATETIME(), Note = s.Note
WHEN NOT MATCHED THEN
  INSERT (Id, Version, Note) VALUES (s.Id, s.Version, s.Note);
`;

/**
 * v8: cancel an unapproved yarane draft. Approved cancel stays admin-only.
 * ALTER must be its own batch: SQL Server compiles UPDATE against CanCancel
 * before the ALTER runs, so one batch fails and the column is never added.
 */
const SCHEMA_V8_ADD = `
IF COL_LENGTH(N'dbo.PanelUser', N'CanCancel') IS NULL
BEGIN
  ALTER TABLE dbo.PanelUser ADD
    CanCancel bit NOT NULL
      CONSTRAINT DF_PanelUser_CanCancel DEFAULT (0);
END
`;

const SCHEMA_V8_BACKFILL = `
UPDATE dbo.PanelUser
SET CanCancel = 1,
    UpdatedAt = SYSUTCDATETIME()
WHERE Role = N'admin' AND ISNULL(CanCancel, 0) = 0;

MERGE dbo.AppSchemaVersion AS t
USING (SELECT 1 AS Id, 8 AS Version, N'v8: CanCancel' AS Note) AS s
  ON t.Id = s.Id
WHEN MATCHED AND t.Version < 8 THEN
  UPDATE SET Version = s.Version, AppliedAt = SYSUTCDATETIME(), Note = s.Note
WHEN NOT MATCHED THEN
  INSERT (Id, Version, Note) VALUES (s.Id, s.Version, s.Note);
`;

/** v7: all panel admins get CanDownloadDraft. */
const SCHEMA_V7 = `
UPDATE dbo.PanelUser
SET CanDownloadDraft = 1,
    UpdatedAt = SYSUTCDATETIME()
WHERE Role = N'admin' AND ISNULL(CanDownloadDraft, 0) = 0;

MERGE dbo.AppSchemaVersion AS t
USING (SELECT 1 AS Id, 7 AS Version, N'v7: admins CanDownloadDraft' AS Note) AS s
  ON t.Id = s.Id
WHEN MATCHED AND t.Version < 7 THEN
  UPDATE SET Version = s.Version, AppliedAt = SYSUTCDATETIME(), Note = s.Note
WHEN NOT MATCHED THEN
  INSERT (Id, Version, Note) VALUES (s.Id, s.Version, s.Note);
`;

let panelAuthSchemaReady: Promise<void> | null = null;

export async function ensurePanelAuthSchema() {
  if (!appDbEnabled()) return;
  if (!panelAuthSchemaReady) {
    panelAuthSchemaReady = ensurePanelAuthSchemaOnce().catch((err) => {
      panelAuthSchemaReady = null;
      throw err;
    });
  }
  try {
    await Promise.race([
      panelAuthSchemaReady,
      new Promise<never>((_, reject) =>
        setTimeout(
          () => reject(new Error("Panel schema check timed out")),
          12_000,
        ),
      ),
    ]);
  } catch (err) {
    panelAuthSchemaReady = null;
    throw err;
  }
}

async function ensurePanelAuthSchemaOnce() {
  await ensureAppSchema();
  const pool = await getAppPool();
  await pool.request().query(SCHEMA_V2);
  await pool.request().query(SCHEMA_V3);
  await pool.request().query(SCHEMA_V4);
  await pool.request().query(SCHEMA_V5);
  await pool.request().query(SCHEMA_V6);
  await pool.request().query(SCHEMA_V7);
  await pool.request().query(SCHEMA_V8_ADD);
  await pool.request().query(SCHEMA_V8_BACKFILL);
  if (!seeded) {
    seeded = true;
    await seedPanelDataIfEmpty().catch(() => undefined);
  }
}

function mapUserRow(r: Record<string, unknown>): PanelUserRow {
  const localBypass = Number(r.LocalBypass) === 1 || r.LocalBypass === true;
  let password = "";
  if (r.PasswordEnc) {
    try {
      password = decryptSecret(String(r.PasswordEnc));
    } catch {
      password = "";
    }
  }
  const dept = r.Department != null ? String(r.Department).trim() : "";
  return {
    username: String(r.Username),
    password,
    displayName: String(r.DisplayName || r.Username),
    role: (String(r.Role) as UserRole) || "operator",
    localBypass,
    hqUserId: r.HqUserId ? String(r.HqUserId) : undefined,
    department: dept || undefined,
    isEnabled: !(Number(r.IsEnabled) === 0 || r.IsEnabled === false),
    canCreate: !(Number(r.CanCreate) === 0 || r.CanCreate === false),
    canApprove: !(Number(r.CanApprove) === 0 || r.CanApprove === false),
    // Missing column / null → allow (backward compatible with pre-v3).
    canDownloadDiskette: !(
      Number(r.CanDownloadDiskette) === 0 || r.CanDownloadDiskette === false
    ),
    // Missing column / null → deny (opt-in draft download).
    canDownloadDraft:
      Number(r.CanDownloadDraft) === 1 || r.CanDownloadDraft === true,
    // Missing column / null → deny (opt-in observe-all).
    canObserve: Number(r.CanObserve) === 1 || r.CanObserve === true,
    canCancel:
      String(r.Role) === "admin" ||
      Number(r.CanCancel) === 1 ||
      r.CanCancel === true,
    source: "app-db",
  };
}

async function seedPanelDataIfEmpty() {
  const pool = await getAppPool();
  const sql = await getAppSql();
  const countRs = await pool.request().query(`
    SELECT COUNT(*) AS n FROM dbo.PanelUser
  `);
  const n = Number(countRs.recordset[0]?.n || 0);
  if (n === 0) {
    for (const u of DEFAULT_USERS) {
      await upsertPanelUser(u, { actor: "seed" });
    }
    // Migrate access file if present
    const accessPath = path.join(process.cwd(), "data", "user-supply-access.json");
    try {
      const raw = await fs.readFile(accessPath, "utf8");
      const parsed = JSON.parse(raw) as AccessFileShape;
      if (typeof parsed.enforced === "boolean") {
        await setAccessEnforced(parsed.enforced, "seed");
      }
      for (const row of parsed.users || []) {
        await replaceUserGrants(
          row.username,
          row.typeRefs || [],
          {
            canCreate: row.canCreate !== false,
            canApprove: row.canApprove !== false,
            canDownloadDiskette: row.canDownloadDiskette !== false,
            canObserve: row.canObserve === true,
            actor: "seed",
          },
        );
      }
    } catch {
      /* no file */
    }
  }

  // Seed secrets from env (only missing keys)
  await seedSecretsFromEnv("seed");

  // Non-secret settings
  const settingKeys: Array<[string, string]> = [
    ["PAYDISK_LIVE", process.env.PAYDISK_LIVE || "false"],
    ["PAYDISK_CALC_DRAFT", process.env.PAYDISK_CALC_DRAFT || "false"],
    ["PAYDISK_DB_TARGET", process.env.PAYDISK_DB_TARGET || "prod"],
    ["PAYDISK_HQ_WRITES", process.env.PAYDISK_HQ_WRITES || "false"],
    ["PAYDISK_IT_SYNC_BACKGROUND", process.env.PAYDISK_IT_SYNC_BACKGROUND || "true"],
    ["PAYDISK_ARMAGHAN_WRITE", process.env.PAYDISK_ARMAGHAN_WRITE || "false"],
    ["PAYDISK_SAYAH_MODE", process.env.PAYDISK_SAYAH_MODE || ""],
    ["PAYDISK_SAYAH_BASE_URL", process.env.PAYDISK_SAYAH_BASE_URL || ""],
    ["PAYDISK_YARANE_DISKETTE_UNC", process.env.PAYDISK_YARANE_DISKETTE_UNC || ""],
    ["PAYDISK_ARMAGHAN_DISKETTE_BASE", process.env.PAYDISK_ARMAGHAN_DISKETTE_BASE || ""],
  ];
  for (const [key, value] of settingKeys) {
    if (!value) continue;
    const req = pool.request();
    req.input("key", sql.NVarChar, key);
    req.input("val", sql.NVarChar, JSON.stringify(value));
    req.input("by", sql.NVarChar, "seed");
    await req.query(`
      IF NOT EXISTS (SELECT 1 FROM dbo.AppSetting WHERE [Key] = @key)
        INSERT INTO dbo.AppSetting ([Key], ValueJson, UpdatedBy)
        VALUES (@key, @val, @by);
    `);
  }

  usersCache = null;
}

/** Keys that must stay in process env (bootstrap / connection). */
const ENV_BOOTSTRAP_KEYS = new Set([
  "PAYDISK_APP_SQL_HOST",
  "PAYDISK_APP_SQL_DATABASE",
  "PAYDISK_APP_SQL_CONNECTION",
  "PAYDISK_APP_SQL_DISABLED",
  "PAYDISK_TEST_SQL_HOST",
  "PAYDISK_TEST_SQL_DATABASE",
  "PAYDISK_TEST_SQL_CONNECTION",
  "PAYDISK_TEST_SQL_ODBC_DRIVER",
  "PAYDISK_SESSION_SECRET",
  "PAYDISK_SECRETS_KEY",
  "PAYDISK_USERS_JSON",
]);

const SECRET_ENV_PREFIXES = ["PAYDISK_"];

export async function seedSecretsFromEnv(actor = "system") {
  if (!appDbEnabled()) return { seeded: 0 };
  await ensurePanelAuthSchema();
  const pool = await getAppPool();
  const sql = await getAppSql();
  let seededN = 0;
  for (const [key, value] of Object.entries(process.env)) {
    if (!value) continue;
    if (!SECRET_ENV_PREFIXES.some((p) => key.startsWith(p))) continue;
    if (ENV_BOOTSTRAP_KEYS.has(key)) continue;
    // Skip non-secret-looking flags that we put in AppSetting
    if (
      /_(LIVE|CALC_DRAFT|DB_TARGET|HQ_WRITES|IT_SYNC|ARMAGHAN_WRITE|SAYAH_MODE|COOKIE_SECURE)$/i.test(
        key,
      )
    ) {
      continue;
    }
    // Prefer password / token / key style
    const looksSecret =
      /PASSWORD|SECRET|TOKEN|COOKIE|KEY|B64|USER(?!S_JSON)/i.test(key) ||
      key.includes("SAYAH_") ||
      key.includes("SQL_");
    if (!looksSecret) continue;

    const req = pool.request();
    req.input("key", sql.NVarChar, key);
    req.input("cipher", sql.NVarChar, encryptSecret(value));
    req.input("by", sql.NVarChar, actor);
    req.input("note", sql.NVarChar, "from env");
    const rs = await req.query(`
      IF NOT EXISTS (SELECT 1 FROM dbo.AppSecret WHERE [Key] = @key)
      BEGIN
        INSERT INTO dbo.AppSecret ([Key], Ciphertext, UpdatedBy, Note)
        VALUES (@key, @cipher, @by, @note);
        SELECT 1 AS n;
      END
      ELSE SELECT 0 AS n;
    `);
    if (Number(rs.recordset[0]?.n) === 1) seededN++;
  }
  return { seeded: seededN };
}

export async function upsertPanelUser(
  user: AllowlistUser,
  opts?: {
    actor?: string;
    isEnabled?: boolean;
    canCreate?: boolean;
    canApprove?: boolean;
    canDownloadDiskette?: boolean;
    canDownloadDraft?: boolean;
    canObserve?: boolean;
    canCancel?: boolean;
    /** When set (including ""), write Department; omit to leave existing. */
    department?: string | null;
  },
) {
  await ensurePanelAuthSchema();
  const pool = await getAppPool();
  const sql = await getAppSql();
  const username = normalizeLoginId(user.username);
  const hasLocalPwd = !!(user.password && user.password.length > 0);
  const dept =
    opts?.department !== undefined
      ? String(opts.department || "").trim().slice(0, 100) || null
      : user.department != null
        ? String(user.department).trim().slice(0, 100) || null
        : null;
  const writeDept = opts?.department !== undefined || user.department != null;
  const req = pool.request();
  req.input("username", sql.NVarChar, username);
  req.input("displayName", sql.NVarChar, user.displayName || username);
  req.input("role", sql.NVarChar, user.role);
  req.input(
    "authMode",
    sql.NVarChar,
    user.localBypass || hasLocalPwd ? "local" : "hq_db",
  );
  req.input(
    "passwordHash",
    sql.NVarChar,
    hasLocalPwd ? hashPassword(user.password) : null,
  );
  req.input(
    "passwordEnc",
    sql.NVarChar,
    hasLocalPwd ? encryptSecret(user.password) : null,
  );
  req.input("hqUserId", sql.NVarChar, user.hqUserId || null);
  req.input("localBypass", sql.Int, user.localBypass ? 1 : 0);
  req.input("isEnabled", sql.Int, opts?.isEnabled === false ? 0 : 1);
  req.input(
    "canCreate",
    sql.Int,
    opts?.canCreate === false ? 0 : user.role === "finance_viewer" ? 0 : 1,
  );
  req.input(
    "canApprove",
    sql.Int,
    opts?.canApprove === false ? 0 : user.role === "finance_viewer" ? 0 : 1,
  );
  req.input(
    "canDownloadDiskette",
    sql.Int,
    opts?.canDownloadDiskette === false ? 0 : 1,
  );
  req.input(
    "canDownloadDraft",
    sql.Int,
    opts?.canDownloadDraft === true ? 1 : 0,
  );
  req.input("canObserve", sql.Int, opts?.canObserve === true ? 1 : 0);
  req.input(
    "canCancel",
    sql.Int,
    user.role === "admin" || opts?.canCancel === true ? 1 : 0,
  );
  req.input("department", sql.NVarChar, dept);
  req.input("writeDept", sql.Int, writeDept ? 1 : 0);
  await req.query(`
    MERGE dbo.PanelUser AS t
    USING (SELECT @username AS Username) AS s
      ON t.Username = s.Username
    WHEN MATCHED THEN UPDATE SET
      DisplayName = @displayName,
      Role = @role,
      AuthMode = @authMode,
      PasswordHash = COALESCE(@passwordHash, t.PasswordHash),
      PasswordEnc = COALESCE(@passwordEnc, t.PasswordEnc),
      HqUserId = @hqUserId,
      LocalBypass = @localBypass,
      IsEnabled = @isEnabled,
      CanCreate = @canCreate,
      CanApprove = @canApprove,
      CanDownloadDiskette = @canDownloadDiskette,
      CanDownloadDraft = @canDownloadDraft,
      CanObserve = @canObserve,
      CanCancel = @canCancel,
      Department = CASE WHEN @writeDept = 1 THEN @department ELSE t.Department END,
      UpdatedAt = SYSUTCDATETIME()
    WHEN NOT MATCHED THEN INSERT (
      Username, DisplayName, Role, AuthMode, PasswordHash, PasswordEnc,
      HqUserId, LocalBypass, IsEnabled, CanCreate, CanApprove, CanDownloadDiskette, CanDownloadDraft, CanObserve, CanCancel, Department
    ) VALUES (
      @username, @displayName, @role, @authMode, @passwordHash, @passwordEnc,
      @hqUserId, @localBypass, @isEnabled, @canCreate, @canApprove, @canDownloadDiskette, @canDownloadDraft, @canObserve, @canCancel, @department
    );
  `);
  usersCache = null;
  void writeAppAudit({
    actor: opts?.actor,
    action: "panel-user-upsert",
    entity: "PanelUser",
    entityId: username,
  });
}

export async function loadPanelUsersFromDb(): Promise<PanelUserRow[]> {
  if (!appDbEnabled()) {
    return DEFAULT_USERS.map((u) => ({
      ...u,
      isEnabled: true,
      canCreate: u.role !== "finance_viewer",
      canApprove: u.role !== "finance_viewer",
      canDownloadDiskette: true,
      canDownloadDraft: false,
      canObserve: false,
      canCancel: u.role === "admin",
      source: "default" as const,
    }));
  }
  try {
    await ensurePanelAuthSchema();
    const pool = await getAppPool();
    const rs = await pool.request().query(`
      SELECT * FROM dbo.PanelUser WITH (NOLOCK)
      ORDER BY Username
    `);
    const rows = (rs.recordset as Record<string, unknown>[]).map(mapUserRow);
    if (!rows.length) {
      return DEFAULT_USERS.map((u) => ({
        ...u,
        isEnabled: true,
        canCreate: true,
        canApprove: true,
        canDownloadDiskette: true,
        canDownloadDraft: false,
        canObserve: false,
        canCancel: u.role === "admin",
        source: "default" as const,
      }));
    }
    usersCache = rows;
    return rows;
  } catch (err) {
    console.error(
      "[panel-store] load PanelUser failed",
      err instanceof Error ? err.message : err,
    );
    return DEFAULT_USERS.map((u) => ({
      ...u,
      isEnabled: true,
      canCreate: true,
      canApprove: true,
      canDownloadDiskette: true,
      canDownloadDraft: false,
      canObserve: false,
      canCancel: u.role === "admin",
      source: "default" as const,
    }));
  }
}

/** Sync cache for allowlist checks — hydrate with refreshPanelUsersCache(). */
export function getCachedPanelUsers(): PanelUserRow[] {
  if (usersCache?.length) return usersCache;
  const raw = process.env.PAYDISK_USERS_JSON;
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as AllowlistUser[];
      if (Array.isArray(parsed) && parsed.length) {
        return parsed.map((u) => ({
          ...u,
          isEnabled: true,
          canCreate: true,
          canApprove: true,
          canDownloadDiskette: true,
          canDownloadDraft: false,
          canObserve: false,
          canCancel: u.role === "admin",
          source: "env" as const,
        }));
      }
    } catch {
      /* fall through */
    }
  }
  return DEFAULT_USERS.map((u) => ({
    ...u,
    isEnabled: true,
    canCreate: true,
    canApprove: true,
    canDownloadDiskette: true,
    canDownloadDraft: false,
    canObserve: false,
    canCancel: u.role === "admin",
    source: "default" as const,
  }));
}

export async function refreshPanelUsersCache() {
  usersCache = await loadPanelUsersFromDb();
  return usersCache;
}

export async function findPanelUser(
  username: string,
): Promise<PanelUserRow | undefined> {
  const uid = normalizeLoginId(username).toLowerCase();
  if (!usersCache) {
    await refreshPanelUsersCache();
  }
  return getCachedPanelUsers().find((u) => u.username.toLowerCase() === uid);
}

/** Set PayDiskPanel role (admin/operator/…) — independent of HQ IsAdministrator. */
export async function setPanelUserRole(
  username: string,
  role: UserRole,
  opts?: { actor?: string; displayName?: string },
) {
  await ensurePanelAuthSchema();
  const uid = normalizeLoginId(username);
  const existing = await findPanelUser(uid);
  if (!existing) {
    await upsertPanelUser(
      {
        username: uid,
        displayName: opts?.displayName || uid,
        role,
        hqUserId: uid,
        localBypass: false,
      },
      {
        actor: opts?.actor || "settings",
        isEnabled: true,
        canCreate: role === "admin" || role === "operator",
        canApprove: role === "admin" || role === "operator",
        canDownloadDiskette: true,
        canDownloadDraft: role === "admin",
      },
    );
  } else {
    const pool = await getAppPool();
    const sql = await getAppSql();
    const req = pool.request();
    req.input("username", sql.NVarChar, uid);
    req.input("role", sql.NVarChar, role);
    await req.query(`
      UPDATE dbo.PanelUser
      SET Role = @role,
          CanDownloadDraft = CASE WHEN @role = N'admin' THEN 1 ELSE CanDownloadDraft END,
          CanCancel = CASE WHEN @role = N'admin' THEN 1 ELSE CanCancel END,
          UpdatedAt = SYSUTCDATETIME()
      WHERE LOWER(LTRIM(RTRIM(Username))) = LOWER(LTRIM(RTRIM(@username)))
    `);
    usersCache = null;
    void writeAppAudit({
      actor: opts?.actor,
      action: "panel-user-role",
      entity: "PanelUser",
      entityId: uid,
      detail: { role },
    });
  }
  await refreshPanelUsersCache().catch(() => undefined);
  return { username: uid, role };
}

export async function verifyPanelLocalPassword(
  username: string,
  password: string,
): Promise<PanelUserRow | undefined> {
  await ensurePanelAuthSchema().catch(() => undefined);
  const pool = await getAppPool().catch(() => null);
  if (!pool) {
    // fallback handled by callers via findUser
    return undefined;
  }
  const sql = await getAppSql();
  const req = pool.request();
  req.input("username", sql.NVarChar, normalizeLoginId(username));
  const rs = await req.query(`
    SELECT TOP 1 * FROM dbo.PanelUser WITH (NOLOCK)
    WHERE Username = @username AND IsEnabled = 1
  `);
  const row = rs.recordset[0] as Record<string, unknown> | undefined;
  if (!row) return undefined;
  const hash = row.PasswordHash ? String(row.PasswordHash) : "";
  const enc = row.PasswordEnc ? String(row.PasswordEnc) : "";
  let ok = false;
  if (hash && verifyPassword(password, hash)) ok = true;
  else if (enc) {
    try {
      ok = decryptSecret(enc) === password;
    } catch {
      ok = false;
    }
  }
  if (!ok) return undefined;
  const mapped = mapUserRow(row);
  if (!mapped.localBypass && !mapped.password) return undefined;
  return mapped;
}

export async function getAccessEnforced(): Promise<boolean> {
  if (accessEnforcedCache != null) return accessEnforcedCache;
  try {
    await ensurePanelAuthSchema();
    const pool = await getAppPool();
    const rs = await pool.request().query(`
      SELECT ValueJson FROM dbo.AppSetting WITH (NOLOCK)
      WHERE [Key] = N'access.enforced'
    `);
    const raw = rs.recordset[0]?.ValueJson;
    accessEnforcedCache = raw ? JSON.parse(String(raw)) === true : false;
    return accessEnforcedCache;
  } catch {
    return false;
  }
}

export async function setAccessEnforced(enforced: boolean, actor?: string) {
  await ensurePanelAuthSchema();
  const pool = await getAppPool();
  const sql = await getAppSql();
  const req = pool.request();
  req.input("key", sql.NVarChar, "access.enforced");
  req.input("val", sql.NVarChar, JSON.stringify(!!enforced));
  req.input("by", sql.NVarChar, actor || null);
  await req.query(`
    MERGE dbo.AppSetting AS t
    USING (SELECT @key AS [Key]) AS s ON t.[Key] = s.[Key]
    WHEN MATCHED THEN UPDATE SET ValueJson = @val, UpdatedAt = SYSUTCDATETIME(), UpdatedBy = @by
    WHEN NOT MATCHED THEN INSERT ([Key], ValueJson, UpdatedBy) VALUES (@key, @val, @by);
  `);
  accessEnforcedCache = !!enforced;
}

export type SharedGrantRow = {
  username: string;
  displayName: string;
  family: "yarane" | "mostamari";
  typeId: string;
  label: string;
};

/** Other panel users who hold the same supply/type grants as this user. */
export async function listSharedGrants(
  username: string,
): Promise<SharedGrantRow[]> {
  await ensurePanelAuthSchema();
  const pool = await getAppPool();
  const sql = await getAppSql();
  const req = pool.request();
  req.input("username", sql.NVarChar, normalizeLoginId(username).toLowerCase());
  const rs = await req.query(`
    SELECT
      p.Username,
      p.DisplayName,
      g.Family,
      g.TypeId,
      g.Label
    FROM dbo.PanelUserTypeGrant AS mine WITH (NOLOCK)
    INNER JOIN dbo.PanelUserTypeGrant AS g WITH (NOLOCK)
      ON g.Family = mine.Family
     AND g.TypeId = mine.TypeId
     AND LOWER(g.Username) <> LOWER(mine.Username)
    INNER JOIN dbo.PanelUser AS p WITH (NOLOCK)
      ON LOWER(p.Username) = LOWER(g.Username)
    WHERE LOWER(mine.Username) = @username
    ORDER BY g.Family, g.TypeId, p.Username
  `);
  return (rs.recordset as Array<Record<string, unknown>>).map((r) => ({
    username: String(r.Username || ""),
    displayName: String(r.DisplayName || r.Username || ""),
    family: (String(r.Family) === "mostamari" ? "mostamari" : "yarane") as
      | "yarane"
      | "mostamari",
    typeId: String(r.TypeId || ""),
    label: String(r.Label || r.TypeId || ""),
  }));
}

export async function listUserGrants(username: string): Promise<AccessTypeRef[]> {
  await ensurePanelAuthSchema();
  const pool = await getAppPool();
  const sql = await getAppSql();
  const req = pool.request();
  req.input("username", sql.NVarChar, normalizeLoginId(username).toLowerCase());
  const rs = await req.query(`
    SELECT Family, TypeId, Label
    FROM dbo.PanelUserTypeGrant WITH (NOLOCK)
    WHERE LOWER(Username) = @username
    ORDER BY Family, TypeId
  `);
  return (rs.recordset as Array<Record<string, unknown>>).map((r) => ({
    family: (String(r.Family) === "mostamari" ? "mostamari" : "yarane") as
      | "yarane"
      | "mostamari",
    typeId: String(r.TypeId),
    label: String(r.Label || r.TypeId),
  }));
}

export async function listAllAccessUsers(): Promise<
  Array<{
    username: string;
    displayName?: string;
    department?: string;
    dbUserId?: number | null;
    typeRefs: AccessTypeRef[];
    canCreate: boolean;
    canApprove: boolean;
    canDownloadDiskette: boolean;
    canDownloadDraft: boolean;
    canObserve: boolean;
    canCancel: boolean;
  }>
> {
  const users = await loadPanelUsersFromDb();
  const pool = await getAppPool();
  const grantsRs = await pool.request().query(`
    SELECT Username, Family, TypeId, Label
    FROM dbo.PanelUserTypeGrant WITH (NOLOCK)
  `);
  const byUser = new Map<string, AccessTypeRef[]>();
  for (const r of grantsRs.recordset as Array<Record<string, unknown>>) {
    const key = String(r.Username || "").toLowerCase();
    if (!key) continue;
    const list = byUser.get(key) || [];
    list.push({
      family: (String(r.Family) === "mostamari" ? "mostamari" : "yarane") as
        | "yarane"
        | "mostamari",
      typeId: String(r.TypeId),
      label: String(r.Label || r.TypeId),
    });
    byUser.set(key, list);
  }
  return users
    .filter((u) => u.role !== "admin")
    .map((u) => ({
      username: u.username,
      displayName: u.displayName,
      department: u.department,
      dbUserId: null,
      typeRefs: byUser.get(u.username.toLowerCase()) || [],
      canCreate: u.canCreate,
      canApprove: u.canApprove,
      canDownloadDiskette: u.canDownloadDiskette !== false,
      canDownloadDraft: !!u.canDownloadDraft,
      canObserve: !!u.canObserve,
      canCancel: !!u.canCancel,
    }));
}

export async function replaceUserGrants(
  username: string,
  typeRefs: AccessTypeRef[],
  opts?: {
    canCreate?: boolean;
    canApprove?: boolean;
    canDownloadDiskette?: boolean;
    canDownloadDraft?: boolean;
    canObserve?: boolean;
    canCancel?: boolean;
    actor?: string;
    displayName?: string;
    hqUserId?: string | null;
    /** Optional; empty string clears. Undefined = leave unchanged. */
    department?: string | null;
  },
) {
  await ensurePanelAuthSchema();
  const uid = normalizeLoginId(username);
  // Grants live in App DB (PayDiskPanel) — independent of prod/lab/replica switch.
  const existing = await findPanelUser(uid);
  if (!existing) {
    await upsertPanelUser(
      {
        username: uid,
        displayName: opts?.displayName || uid,
        role: "operator",
        hqUserId: opts?.hqUserId || uid,
        localBypass: false,
        department: opts?.department?.trim() || undefined,
      },
      {
        actor: opts?.actor || "settings",
        canCreate: opts?.canCreate !== false,
        canApprove: opts?.canApprove !== false,
        canDownloadDiskette: opts?.canDownloadDiskette !== false,
        canDownloadDraft: opts?.canDownloadDraft === true,
        canObserve: opts?.canObserve === true,
        canCancel: opts?.canCancel === true,
        isEnabled: true,
        department: opts?.department ?? null,
      },
    );
  }

  const pool = await getAppPool();
  const sql = await getAppSql();
  const del = pool.request();
  del.input("username", sql.NVarChar, uid);
  await del.query(`DELETE FROM dbo.PanelUserTypeGrant WHERE Username = @username`);
  for (const t of typeRefs) {
    const req = pool.request();
    req.input("username", sql.NVarChar, uid);
    req.input("family", sql.NVarChar, t.family);
    req.input("typeId", sql.NVarChar, String(t.typeId));
    req.input("label", sql.NVarChar, String(t.label || t.typeId).slice(0, 200));
    await req.query(`
      INSERT INTO dbo.PanelUserTypeGrant (Username, Family, TypeId, Label)
      VALUES (@username, @family, @typeId, @label)
    `);
  }
  if (
    opts?.canCreate != null ||
    opts?.canApprove != null ||
    opts?.canDownloadDiskette != null ||
    opts?.canDownloadDraft != null ||
    opts?.canObserve != null ||
    opts?.canCancel != null ||
    opts?.displayName != null ||
    opts?.department !== undefined
  ) {
    const req = pool.request();
    req.input("username", sql.NVarChar, uid);
    req.input(
      "canCreate",
      sql.Int,
      opts.canCreate == null ? null : opts.canCreate === false ? 0 : 1,
    );
    req.input(
      "canApprove",
      sql.Int,
      opts.canApprove == null ? null : opts.canApprove === false ? 0 : 1,
    );
    req.input(
      "canDownloadDiskette",
      sql.Int,
      opts.canDownloadDiskette == null
        ? null
        : opts.canDownloadDiskette === false
          ? 0
          : 1,
    );
    req.input(
      "canDownloadDraft",
      sql.Int,
      opts.canDownloadDraft == null
        ? null
        : opts.canDownloadDraft === true
          ? 1
          : 0,
    );
    req.input(
      "canObserve",
      sql.Int,
      opts.canObserve == null ? null : opts.canObserve === true ? 1 : 0,
    );
    req.input(
      "canCancel",
      sql.Int,
      opts.canCancel == null ? null : opts.canCancel === true ? 1 : 0,
    );
    req.input(
      "displayName",
      sql.NVarChar,
      (opts.displayName || "").trim() || null,
    );
    req.input(
      "department",
      sql.NVarChar,
      opts.department !== undefined
        ? String(opts.department || "").trim().slice(0, 100) || null
        : null,
    );
    req.input("writeDept", sql.Int, opts.department !== undefined ? 1 : 0);
    req.input("writeName", sql.Int, opts.displayName != null ? 1 : 0);
    await req.query(`
      UPDATE dbo.PanelUser
      SET CanCreate = COALESCE(@canCreate, CanCreate),
          CanApprove = COALESCE(@canApprove, CanApprove),
          CanDownloadDiskette = COALESCE(@canDownloadDiskette, CanDownloadDiskette),
          CanDownloadDraft = COALESCE(@canDownloadDraft, CanDownloadDraft),
          CanObserve = COALESCE(@canObserve, CanObserve),
          CanCancel = COALESCE(@canCancel, CanCancel),
          DisplayName = CASE
            WHEN @writeName = 1 AND @displayName IS NOT NULL THEN @displayName
            ELSE DisplayName
          END,
          Department = CASE WHEN @writeDept = 1 THEN @department ELSE Department END,
          UpdatedAt = SYSUTCDATETIME()
      WHERE LOWER(LTRIM(RTRIM(Username))) = LOWER(LTRIM(RTRIM(@username)))
    `);
  }
  usersCache = null;
  void writeAppAudit({
    actor: opts?.actor,
    action: "panel-grants-replace",
    entity: "PanelUserTypeGrant",
    entityId: uid,
    detail: { count: typeRefs.length },
  });
}

export async function recordLoginEvent(opts: {
  username: string | null;
  outcome: string;
  client: ClientInfo;
  detail?: unknown;
}) {
  try {
    await ensurePanelAuthSchema();
    const pool = await getAppPool();
    const sql = await getAppSql();
    const req = pool.request();
    req.input("username", sql.NVarChar, opts.username);
    req.input("outcome", sql.NVarChar, opts.outcome.slice(0, 30));
    req.input("ip", sql.NVarChar, opts.client.ipAddress);
    req.input("ua", sql.NVarChar, opts.client.userAgent);
    req.input("device", sql.NVarChar, opts.client.deviceFamily);
    req.input("os", sql.NVarChar, opts.client.osFamily);
    req.input("browser", sql.NVarChar, opts.client.browserFamily);
    req.input(
      "detail",
      sql.NVarChar,
      opts.detail == null
        ? null
        : typeof opts.detail === "string"
          ? opts.detail
          : JSON.stringify(opts.detail),
    );
    await req.query(`
      INSERT INTO dbo.AppLoginEvent (
        Username, Outcome, IpAddress, UserAgent, DeviceFamily, OsFamily, BrowserFamily, Detail
      ) VALUES (
        @username, @outcome, @ip, @ua, @device, @os, @browser, @detail
      )
    `);
  } catch {
    /* never break login */
  }
}

export async function listLoginEvents(opts?: {
  page?: number;
  pageSize?: number;
  username?: string;
}) {
  await ensurePanelAuthSchema();
  const page = Math.max(1, opts?.page || 1);
  const pageSize = Math.min(100, Math.max(1, opts?.pageSize || 30));
  const pool = await getAppPool();
  const sql = await getAppSql();
  const where = opts?.username
    ? "WHERE Username = @username"
    : "";
  const countReq = pool.request();
  if (opts?.username) countReq.input("username", sql.NVarChar, opts.username);
  const countRs = await countReq.query(`
    SELECT COUNT_BIG(*) AS total FROM dbo.AppLoginEvent WITH (NOLOCK) ${where}
  `);
  const total = Number(countRs.recordset[0]?.total || 0);
  const dataReq = pool.request();
  dataReq.input("offset", sql.Int, (page - 1) * pageSize);
  dataReq.input("fetchN", sql.Int, pageSize);
  if (opts?.username) dataReq.input("username", sql.NVarChar, opts.username);
  const data = await dataReq.query(`
    SELECT * FROM dbo.AppLoginEvent WITH (NOLOCK)
    ${where}
    ORDER BY At DESC, Id DESC
    OFFSET @offset ROWS FETCH NEXT @fetchN ROWS ONLY
  `);
  return {
    rows: data.recordset as Record<string, unknown>[],
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize) || 1),
  };
}

export async function listAppSecretsMasked() {
  await ensurePanelAuthSchema();
  const pool = await getAppPool();
  const rs = await pool.request().query(`
    SELECT [Key], UpdatedAt, UpdatedBy, Note,
           CASE WHEN Ciphertext IS NULL OR Ciphertext = N'' THEN 0 ELSE 1 END AS Configured
    FROM dbo.AppSecret WITH (NOLOCK)
    ORDER BY [Key]
  `);
  return rs.recordset as Array<Record<string, unknown>>;
}

export async function listAppSettings() {
  await ensurePanelAuthSchema();
  const pool = await getAppPool();
  const rs = await pool.request().query(`
    SELECT [Key], ValueJson, UpdatedAt, UpdatedBy
    FROM dbo.AppSetting WITH (NOLOCK)
    ORDER BY [Key]
  `);
  return rs.recordset as Array<Record<string, unknown>>;
}

export async function setAppSetting(
  key: string,
  value: string,
  actor?: string,
) {
  await ensurePanelAuthSchema();
  const pool = await getAppPool();
  const sql = await getAppSql();
  const req = pool.request();
  req.input("key", sql.NVarChar, key);
  req.input("val", sql.NVarChar, JSON.stringify(value));
  req.input("by", sql.NVarChar, actor || null);
  await req.query(`
    MERGE dbo.AppSetting AS t
    USING (SELECT @key AS [Key]) AS s ON t.[Key] = s.[Key]
    WHEN MATCHED THEN UPDATE SET ValueJson = @val, UpdatedAt = SYSUTCDATETIME(), UpdatedBy = @by
    WHEN NOT MATCHED THEN INSERT ([Key], ValueJson, UpdatedBy) VALUES (@key, @val, @by);
  `);
}

export async function getAppSetting(key: string): Promise<string | null> {
  try {
    await ensurePanelAuthSchema();
    const pool = await getAppPool();
    const sql = await getAppSql();
    const req = pool.request();
    req.input("key", sql.NVarChar, key);
    const rs = await req.query(`
      SELECT ValueJson FROM dbo.AppSetting WITH (NOLOCK) WHERE [Key] = @key
    `);
    const raw = rs.recordset[0]?.ValueJson;
    if (raw == null) return process.env[key] ?? null;
    try {
      return String(JSON.parse(String(raw)));
    } catch {
      return String(raw);
    }
  } catch {
    return process.env[key] ?? null;
  }
}

export async function getAppSecretPlain(key: string): Promise<string | null> {
  try {
    await ensurePanelAuthSchema();
    const pool = await getAppPool();
    const sql = await getAppSql();
    const req = pool.request();
    req.input("key", sql.NVarChar, key);
    const rs = await req.query(`
      SELECT Ciphertext FROM dbo.AppSecret WITH (NOLOCK) WHERE [Key] = @key
    `);
    const cipher = rs.recordset[0]?.Ciphertext;
    if (!cipher) return process.env[key] ?? null;
    return decryptSecret(String(cipher));
  } catch {
    return process.env[key] ?? null;
  }
}
