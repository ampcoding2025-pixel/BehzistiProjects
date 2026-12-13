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

export type AccessStatus = "pending" | "approved" | "rejected";

export type PanelUserRow = AllowlistUser & {
  isEnabled: boolean;
  canCreate: boolean;
  canApprove: boolean;
  accessStatus: AccessStatus;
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

export async function ensurePanelAuthSchema() {
  if (!appDbEnabled()) return;
  await ensureAppSchema();
  const pool = await getAppPool();
  await pool.request().query(SCHEMA_V2);
  // v3: access approval gate (pending until admin approves)
  await pool.request().query(`
IF COL_LENGTH(N'dbo.PanelUser', N'AccessStatus') IS NULL
BEGIN
  ALTER TABLE dbo.PanelUser ADD AccessStatus nvarchar(20) NULL;
END
UPDATE dbo.PanelUser
SET AccessStatus = N'approved'
WHERE AccessStatus IS NULL OR LTRIM(RTRIM(AccessStatus)) = N'';
IF COL_LENGTH(N'dbo.PanelUser', N'AccessStatus') IS NOT NULL
BEGIN
  ALTER TABLE dbo.PanelUser ALTER COLUMN AccessStatus nvarchar(20) NOT NULL;
END
IF NOT EXISTS (
  SELECT 1 FROM sys.default_constraints dc
  INNER JOIN sys.columns c ON c.default_object_id = dc.object_id
  WHERE dc.parent_object_id = OBJECT_ID(N'dbo.PanelUser')
    AND c.name = N'AccessStatus'
)
BEGIN
  ALTER TABLE dbo.PanelUser
    ADD CONSTRAINT DF_PanelUser_AccessStatus DEFAULT (N'approved') FOR AccessStatus;
END
MERGE dbo.AppSchemaVersion AS t
USING (SELECT 1 AS Id, 3 AS Version, N'v3: PanelUser.AccessStatus pending/approved' AS Note) AS s
  ON t.Id = s.Id
WHEN MATCHED AND t.Version < 3 THEN
  UPDATE SET Version = s.Version, AppliedAt = SYSUTCDATETIME(), Note = s.Note
WHEN NOT MATCHED THEN
  INSERT (Id, Version, Note) VALUES (s.Id, s.Version, s.Note);
`);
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
  const rawStatus = String(r.AccessStatus || "approved").toLowerCase();
  const accessStatus: AccessStatus =
    rawStatus === "pending" || rawStatus === "rejected"
      ? rawStatus
      : "approved";
  return {
    username: String(r.Username),
    password,
    displayName: String(r.DisplayName || r.Username),
    role: (String(r.Role) as UserRole) || "operator",
    localBypass,
    hqUserId: r.HqUserId ? String(r.HqUserId) : undefined,
    isEnabled: !(Number(r.IsEnabled) === 0 || r.IsEnabled === false),
    canCreate: !(Number(r.CanCreate) === 0 || r.CanCreate === false),
    canApprove: !(Number(r.CanApprove) === 0 || r.CanApprove === false),
    accessStatus,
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
    /** When set, writes AccessStatus (insert always uses this or approved). */
    accessStatus?: AccessStatus;
    /** If true on insert only: new users start as pending. */
    pendingIfNew?: boolean;
  },
) {
  await ensurePanelAuthSchema();
  const pool = await getAppPool();
  const sql = await getAppSql();
  const username = normalizeLoginId(user.username);
  const hasLocalPwd = !!(user.password && user.password.length > 0);
  const insertStatus: AccessStatus =
    opts?.accessStatus ||
    (opts?.pendingIfNew ? "pending" : "approved");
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
  req.input("accessStatus", sql.NVarChar, insertStatus);
  req.input(
    "setStatus",
    sql.Int,
    opts?.accessStatus != null ? 1 : 0,
  );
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
      AccessStatus = CASE WHEN @setStatus = 1 THEN @accessStatus ELSE t.AccessStatus END,
      UpdatedAt = SYSUTCDATETIME()
    WHEN NOT MATCHED THEN INSERT (
      Username, DisplayName, Role, AuthMode, PasswordHash, PasswordEnc,
      HqUserId, LocalBypass, IsEnabled, CanCreate, CanApprove, AccessStatus
    ) VALUES (
      @username, @displayName, @role, @authMode, @passwordHash, @passwordEnc,
      @hqUserId, @localBypass, @isEnabled, @canCreate, @canApprove, @accessStatus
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

export async function setPanelUserAccessStatus(
  username: string,
  accessStatus: AccessStatus,
  opts?: { actor?: string; role?: UserRole },
) {
  await ensurePanelAuthSchema();
  const pool = await getAppPool();
  const sql = await getAppSql();
  const uid = normalizeLoginId(username);
  const req = pool.request();
  req.input("username", sql.NVarChar, uid);
  req.input("status", sql.NVarChar, accessStatus);
  req.input("role", sql.NVarChar, opts?.role || null);
  await req.query(`
    UPDATE dbo.PanelUser
    SET AccessStatus = @status,
        Role = COALESCE(@role, Role),
        IsEnabled = CASE WHEN @status = N'rejected' THEN 0 ELSE 1 END,
        UpdatedAt = SYSUTCDATETIME()
    WHERE Username = @username
  `);
  usersCache = null;
  void writeAppAudit({
    actor: opts?.actor,
    action: "panel-user-access-status",
    entity: "PanelUser",
    entityId: uid,
    detail: { accessStatus, role: opts?.role },
  });
}

export async function listPendingPanelUsers(): Promise<PanelUserRow[]> {
  const all = await loadPanelUsersFromDb();
  return all.filter((u) => u.accessStatus === "pending");
}

export async function loadPanelUsersFromDb(): Promise<PanelUserRow[]> {
  if (!appDbEnabled()) {
    return DEFAULT_USERS.map((u) => ({
      ...u,
      isEnabled: true,
      canCreate: u.role !== "finance_viewer",
      canApprove: u.role !== "finance_viewer",
      accessStatus: "approved" as const,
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
        accessStatus: "approved" as const,
        source: "default" as const,
      }));
    }
    usersCache = rows;
    return rows;
  } catch {
    return DEFAULT_USERS.map((u) => ({
      ...u,
      isEnabled: true,
      canCreate: true,
      canApprove: true,
      accessStatus: "approved" as const,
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
          accessStatus: "approved" as const,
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
    accessStatus: "approved" as const,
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

/**
 * Fast path for /api/auth/me — one-row lookup, no full PanelUser table load.
 * Also patches usersCache for this username when present.
 */
export async function findPanelUserLite(
  username: string,
): Promise<PanelUserRow | undefined> {
  const uid = normalizeLoginId(username);
  if (!appDbEnabled()) {
    return findPanelUser(uid);
  }
  try {
    const pool = await getAppPool();
    const sql = await getAppSql();
    const req = pool.request();
    req.input("username", sql.NVarChar, uid);
    const rs = await req.query(`
      SELECT TOP 1 *
      FROM dbo.PanelUser WITH (NOLOCK)
      WHERE Username = @username
    `);
    const row = rs.recordset[0] as Record<string, unknown> | undefined;
    if (!row) return undefined;
    const mapped = mapUserRow(row);
    if (usersCache) {
      const i = usersCache.findIndex(
        (u) => u.username.toLowerCase() === mapped.username.toLowerCase(),
      );
      if (i >= 0) usersCache[i] = mapped;
      else usersCache.push(mapped);
    }
    return mapped;
  } catch {
    return findPanelUser(uid).catch(() => undefined);
  }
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

export async function listUserGrants(username: string): Promise<AccessTypeRef[]> {
  await ensurePanelAuthSchema();
  const pool = await getAppPool();
  const sql = await getAppSql();
  const req = pool.request();
  req.input("username", sql.NVarChar, normalizeLoginId(username));
  const rs = await req.query(`
    SELECT Family, TypeId, Label
    FROM dbo.PanelUserTypeGrant WITH (NOLOCK)
    WHERE Username = @username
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
    dbUserId?: number | null;
    typeRefs: AccessTypeRef[];
    canCreate: boolean;
    canApprove: boolean;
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
    const u = String(r.Username);
    const list = byUser.get(u) || [];
    list.push({
      family: (String(r.Family) === "mostamari" ? "mostamari" : "yarane") as
        | "yarane"
        | "mostamari",
      typeId: String(r.TypeId),
      label: String(r.Label || r.TypeId),
    });
    byUser.set(u, list);
  }
  return users
    .filter((u) => u.role !== "admin")
    .map((u) => ({
      username: u.username,
      displayName: u.displayName,
      dbUserId: null,
      typeRefs: byUser.get(u.username) || [],
      canCreate: u.canCreate,
      canApprove: u.canApprove,
    }));
}

export async function replaceUserGrants(
  username: string,
  typeRefs: AccessTypeRef[],
  opts?: { canCreate?: boolean; canApprove?: boolean; actor?: string },
) {
  await ensurePanelAuthSchema();
  const pool = await getAppPool();
  const sql = await getAppSql();
  const uid = normalizeLoginId(username);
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
  if (opts?.canCreate != null || opts?.canApprove != null) {
    const req = pool.request();
    req.input("username", sql.NVarChar, uid);
    req.input("canCreate", sql.Int, opts.canCreate === false ? 0 : 1);
    req.input("canApprove", sql.Int, opts.canApprove === false ? 0 : 1);
    await req.query(`
      UPDATE dbo.PanelUser
      SET CanCreate = @canCreate, CanApprove = @canApprove, UpdatedAt = SYSUTCDATETIME()
      WHERE Username = @username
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
