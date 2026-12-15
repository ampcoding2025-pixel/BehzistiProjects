/**
 * PayDiskPanel application database — panel-owned state
 * (pay holds, audit, future app tables). Separate from AmarDB / DB_Mostamary.
 *
 * Default: lab SQL 10.0.28.10, database PayDiskPanel, Windows auth.
 */
import { join } from "path";
import { pathToFileURL } from "url";
import { appendFileSync, mkdirSync, readFileSync } from "fs";
import { DB_TARGETS, peekActiveTarget } from "@/lib/db/config";

type AnyRequest = {
  timeout?: number;
  input: (...args: unknown[]) => AnyRequest;
  query: (q: string) => Promise<{
    recordset: Record<string, unknown>[];
    rowsAffected?: number | number[];
  }>;
};

type AnyPool = {
  request: () => AnyRequest;
  close: () => Promise<void>;
};

type SqlModule = {
  connect: (cfg: object) => Promise<AnyPool>;
  ConnectionPool: new (cfg: object) => { connect: () => Promise<AnyPool> };
  NVarChar: unknown;
  Int: unknown;
  BigInt: unknown;
  Decimal: unknown;
  DateTime2?: unknown;
};

type DriversApi = {
  loadWindows: () => SqlModule;
  loadTedious?: () => unknown;
};

/**
 * After App DB binds msnodesqlv8, put HQ Tedious back so the next prod
 * pool.request() does not hit «connection.queryRaw is not a function».
 */
function restoreHqDriverAfterAppDb() {
  try {
    const active = peekActiveTarget();
    if (DB_TARGETS[active]?.auth === "windows") return;
    driversApi?.loadTedious?.();
  } catch {
    /* ignore */
  }
}

let pool: AnyPool | null = null;
let inflight: Promise<AnyPool> | null = null;
let sqlTypes: SqlModule | null = null;
let driversApi: DriversApi | null = null;
let schemaReady = false;

export function appDbHost() {
  return (
    process.env.PAYDISK_APP_SQL_HOST ||
    process.env.PAYDISK_TEST_SQL_HOST ||
    "10.0.28.10"
  );
}

export function appDbName() {
  return process.env.PAYDISK_APP_SQL_DATABASE || "PayDiskPanel";
}

export function appDbEnabled() {
  return process.env.PAYDISK_APP_SQL_DISABLED !== "true";
}

/** Normalize ODBC attrs so Driver 17/18 both accept the string. */
function sanitizeOdbcCs(cs: string) {
  return cs
    .replace(/;?\s*Encrypt\s*=\s*true\s*/gi, ";Encrypt=yes")
    .replace(/;?\s*Encrypt\s*=\s*false\s*/gi, ";Encrypt=no")
    .replace(/;?\s*trustedConnection\s*=\s*[^;]*/gi, ";")
    .replace(/;;+/g, ";")
    .replace(/^;|;$/g, "")
    .trim();
}

/** Known-good App DB strings (tried in order). Independent of lab/prod switch. */
function appConnectionCandidates(): string[] {
  const host = appDbHost();
  const db = appDbName();
  // Never include LoginTimeout — Driver 18 rejects it as Invalid attribute.
  const hardcoded = [
    `Driver={ODBC Driver 17 for SQL Server};Server=${host};Database=${db};Trusted_Connection=Yes;TrustServerCertificate=Yes;`,
    `Driver={ODBC Driver 17 for SQL Server};Server=${host};Database=${db};Trusted_Connection=Yes;`,
    `Driver={ODBC Driver 18 for SQL Server};Server=${host};Database=${db};Trusted_Connection=Yes;Encrypt=yes;TrustServerCertificate=yes;`,
    `Driver={SQL Server};Server=${host};Database=${db};Trusted_Connection=Yes;`,
  ];
  const fromEnv: string[] = [];
  const pushEnv = (cs?: string | null) => {
    const s = cs?.trim();
    if (!s) return;
    if (/Driver\s*=\s*;/i.test(s) || /Driver\s*=\s*Server=/i.test(s)) return;
    fromEnv.push(
      sanitizeOdbcCs(s).replace(/;?\s*LoginTimeout\s*=\s*[^;]*/gi, ""),
    );
  };
  pushEnv(process.env.PAYDISK_APP_SQL_CONNECTION);
  // Prefer SQL-auth env (works under NSSM LocalSystem) before Windows-auth hardcoded.
  const sqlAuth = fromEnv.filter((s) => /;Uid=/i.test(s) || /;User Id=/i.test(s));
  const restEnv = fromEnv.filter((s) => !/;Uid=/i.test(s) && !/;User Id=/i.test(s));
  return [
    ...new Set(
      [...sqlAuth, ...hardcoded, ...restEnv].map((s) =>
        s.replace(/;;+/g, ";").replace(/^;|;$/g, ""),
      ),
    ),
  ];
}

function defaultConnectionString() {
  return appConnectionCandidates()[0];
}

function logAppOdbc(line: string) {
  try {
    const dir = join(process.cwd(), "data");
    mkdirSync(dir, { recursive: true });
    appendFileSync(
      join(dir, "app-odbc.log"),
      `[${new Date().toISOString()}] ${line}\n`,
      "utf8",
    );
  } catch {
    /* ignore */
  }
}

async function getDriversApi(): Promise<DriversApi> {
  if (driversApi) return driversApi;
  // Same driver loader as ops pools (avoids webpack bundling msnodesqlv8).
  const href = pathToFileURL(
    join(process.cwd(), "src/lib/db/sql-drivers.cjs"),
  ).href;
  const loaded = (await import(/* webpackIgnore: true */ href)) as {
    loadWindows?: () => SqlModule;
    loadTedious?: () => unknown;
    default?: DriversApi;
  };
  const api = (loaded.default ?? loaded) as DriversApi;
  if (!api.loadWindows) {
    throw new Error("sql-drivers.cjs: loadWindows missing");
  }
  driversApi = api;
  return api;
}

/**
 * Always rebind msnodesqlv8 — mssql keeps one process-wide shared.driver;
 * Tedious (prod/replica) overwrites it and then App DB connect fails with
 * "config.server property is required".
 */
async function loadWindowsSql(): Promise<SqlModule> {
  const api = await getDriversApi();
  sqlTypes = api.loadWindows();
  return sqlTypes;
}

function wrapAppPool(raw: AnyPool): AnyPool {
  return {
    request: () => {
      if (!driversApi) {
        throw new Error("درایور App DB هنوز بارگذاری نشده");
      }
      // Rebind before every request (ops pools may have switched to Tedious).
      driversApi.loadWindows();
      const req = raw.request();
      // Request is already bound to msnodesqlv8 — restore HQ driver for peers.
      restoreHqDriverAfterAppDb();
      return req;
    },
    close: () => raw.close(),
  };
}

function friendlyAppDbError(err: unknown): Error {
  const base = err instanceof Error ? err.message : String(err);
  if (/config\.server/i.test(base)) {
    return new Error(
      `اتصال به دیتابیس برنامه (${appDbHost()}/${appDbName()}) برقرار نشد — درایور Windows/ODBC لازم است. اگر Node زیر۲۲ دارید ارتقا دهید یا PAYDISK_APP_SQL_* را در .env.local بررسی کنید.`,
    );
  }
  if (/Cannot open database|does not exist/i.test(base)) {
    return new Error(
      `دیتابیس ${appDbName()} روی ${appDbHost()} وجود ندارد — یک‌بار npm run db:app-init را اجرا کنید.`,
    );
  }
  return err instanceof Error
    ? err
    : new Error(`اتصال به دیتابیس برنامه ناموفق — ${base}`);
}

/** Expose mssql types bound to the Windows driver used by the app pool. */
export async function getAppSql() {
  return loadWindowsSql();
}

function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(
      () => reject(new Error(`${label} timed out after ${ms}ms`)),
      ms,
    );
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

export async function getAppPool(): Promise<AnyPool> {
  if (!appDbEnabled()) {
    throw new Error("دیتابیس برنامه PayDiskPanel غیرفعال است (PAYDISK_APP_SQL_DISABLED)");
  }
  if (pool) {
    await loadWindowsSql();
    // Do not leave msnodesqlv8 bound — first HQ query after login races this.
    restoreHqDriverAfterAppDb();
    return pool;
  }
  if (inflight) return inflight;
  inflight = (async () => {
    // Rebind AFTER any 155/Tedious use — App DB is always Windows/ODBC.
    const sql = await loadWindowsSql();
    let candidates = appConnectionCandidates();
    // Under NSSM LocalSystem, Windows-auth candidates hang/fail — if SQL auth
    // is configured, only try those (avoids wedging inflight for minutes).
    const sqlOnly = candidates.filter(
      (s) => /;Uid=/i.test(s) || /;User Id=/i.test(s),
    );
    if (sqlOnly.length) candidates = sqlOnly;

    let lastErr: unknown;
    for (const connectionString of candidates) {
      try {
        logAppOdbc(`try ${connectionString.replace(/Pwd=[^;]+/gi, "Pwd=***")}`);
        const connectP = new sql.ConnectionPool({
          connectionString,
          connectionTimeout: 8_000,
          requestTimeout: 30_000,
        }).connect();
        const raw = await withTimeout(connectP, 10_000, "App DB connect");
        // Rebind after await — prod Tedious may have flipped shared.driver.
        await loadWindowsSql();
        const pingReq = raw.request();
        restoreHqDriverAfterAppDb();
        await withTimeout(pingReq.query("SELECT 1 AS ok"), 8_000, "App DB ping");
        await loadWindowsSql();
        pool = wrapAppPool(raw);
        restoreHqDriverAfterAppDb();
        logAppOdbc(`ok ${connectionString.replace(/Pwd=[^;]+/gi, "Pwd=***")}`);
        return pool;
      } catch (err) {
        lastErr = err;
        const msg = err instanceof Error ? err.message : String(err);
        logAppOdbc(`fail ${msg}`);
        // Always try next candidate (login failed, timeout, bad attr, …)
      }
    }
    pool = null;
    throw friendlyAppDbError(lastErr);
  })().finally(() => {
    inflight = null;
  });
  return inflight;
}

export async function closeAppPool() {
  if (pool) {
    try {
      await pool.close();
    } catch {
      /* ignore */
    }
    pool = null;
  }
  schemaReady = false;
}

const INIT_SQL = `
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

IF OBJECT_ID(N'dbo.MostamariPayHold', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.MostamariPayHold (
    Id bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_MostamariPayHold PRIMARY KEY,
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
END

IF OBJECT_ID(N'dbo.AppAuditLog', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.AppAuditLog (
    Id bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_AppAuditLog PRIMARY KEY,
    At datetime2 NOT NULL CONSTRAINT DF_AppAuditLog_At DEFAULT (SYSUTCDATETIME()),
    Actor nvarchar(100) NULL,
    Action nvarchar(80) NOT NULL,
    Entity nvarchar(80) NULL,
    EntityId nvarchar(80) NULL,
    Detail nvarchar(max) NULL
  );
END

IF NOT EXISTS (SELECT 1 FROM dbo.AppSchemaVersion WHERE Id = 1)
  INSERT INTO dbo.AppSchemaVersion (Id, Version, Note)
  VALUES (1, 1, N'initial: MostamariPayHold + AppAuditLog');
`;

/** Ensure tables exist (idempotent). Safe to call on every request path once. */
export async function ensureAppSchema(): Promise<void> {
  if (schemaReady) return;
  const p = await getAppPool();
  await p.request().query(INIT_SQL);
  schemaReady = true;
}

export async function appDbHealth(): Promise<{
  ok: boolean;
  host: string;
  database: string;
  version: number | null;
  message: string;
}> {
  const host = appDbHost();
  const database = appDbName();
  if (!appDbEnabled()) {
    return {
      ok: false,
      host,
      database,
      version: null,
      message: "غیرفعال",
    };
  }
  try {
    await ensureAppSchema();
    const p = await getAppPool();
    const rs = await p.request().query(`
      SELECT DB_NAME() AS db,
             (SELECT TOP 1 Version FROM dbo.AppSchemaVersion ORDER BY Id) AS version
    `);
    const row = rs.recordset[0] || {};
    return {
      ok: true,
      host,
      database: String(row.db || database),
      version: row.version == null ? null : Number(row.version),
      message: "متصل",
    };
  } catch (err) {
    return {
      ok: false,
      host,
      database,
      version: null,
      message: err instanceof Error ? err.message : String(err),
    };
  }
}

/** Best-effort audit row — never throws to callers. */
export async function writeAppAudit(opts: {
  actor?: string | null;
  action: string;
  entity?: string | null;
  entityId?: string | null;
  detail?: unknown;
}) {
  try {
    await ensureAppSchema();
    const p = await getAppPool();
    const sql = await getAppSql();
    const req = p.request();
    req.input("actor", sql.NVarChar, (opts.actor || "").slice(0, 100) || null);
    req.input("action", sql.NVarChar, opts.action.slice(0, 80));
    req.input("entity", sql.NVarChar, (opts.entity || "").slice(0, 80) || null);
    req.input(
      "entityId",
      sql.NVarChar,
      (opts.entityId || "").slice(0, 80) || null,
    );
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
      INSERT INTO dbo.AppAuditLog (Actor, Action, Entity, EntityId, Detail)
      VALUES (@actor, @action, @entity, @entityId, @detail)
    `);
  } catch {
    /* ignore audit failures */
  }
}

/** Migrate legacy JSON holds file into app DB if present. */
export async function migrateJsonHoldsIfNeeded() {
  const file = join(process.cwd(), "data", "mostamari-pay-holds.json");
  let raw: string;
  try {
    raw = readFileSync(file, "utf8");
  } catch {
    return { migrated: 0 };
  }
  let parsed: { rows?: Array<Record<string, unknown>> };
  try {
    parsed = JSON.parse(raw) as { rows?: Array<Record<string, unknown>> };
  } catch {
    return { migrated: 0 };
  }
  const rows = Array.isArray(parsed.rows) ? parsed.rows : [];
  if (!rows.length) return { migrated: 0 };

  await ensureAppSchema();
  const p = await getAppPool();
  const sql = await getAppSql();
  let migrated = 0;
  for (const r of rows) {
    const req = p.request();
    const rowKey = String(r.id || "").replace(/-/g, "").slice(0, 40) || null;
    if (!rowKey) continue;
    req.input("trId", sql.Int, Number(r.transactionId));
    req.input("personId", sql.BigInt, Number(r.personId));
    req.input("acc", sql.NVarChar, String(r.accountNumber || ""));
    req.input(
      "sl",
      sql.Int,
      r.supplyLocationId == null ? null : Number(r.supplyLocationId),
    );
    req.input("nid", sql.NVarChar, r.nid == null ? null : String(r.nid));
    req.input(
      "fn",
      sql.NVarChar,
      r.firstName == null ? null : String(r.firstName),
    );
    req.input(
      "ln",
      sql.NVarChar,
      r.lastName == null ? null : String(r.lastName),
    );
    req.input(
      "money",
      sql.NVarChar,
      r.money == null ? null : String(r.money),
    );
    req.input(
      "reason",
      sql.NVarChar,
      r.reason == null ? null : String(r.reason),
    );
    req.input("status", sql.NVarChar, String(r.status || "pending"));
    req.input(
      "heldBy",
      sql.NVarChar,
      r.heldBy == null ? null : String(r.heldBy),
    );
    req.input(
      "notes",
      sql.NVarChar,
      r.notes == null ? null : String(r.notes),
    );
    req.input("rowKey", sql.NVarChar, rowKey);
    try {
      const rs = await req.query(`
        IF NOT EXISTS (SELECT 1 FROM dbo.MostamariPayHold WHERE RowKey = @rowKey)
        BEGIN
          INSERT INTO dbo.MostamariPayHold (
            TransactionId, PersonId, SupplyLocationId, AccountNumber,
            NID, FirstName, LastName, Money, Reason, Status, HeldBy, Notes, RowKey
          ) VALUES (
            @trId, @personId, @sl, @acc,
            @nid, @fn, @ln, TRY_CONVERT(decimal(18,0), @money), @reason, @status, @heldBy, @notes, @rowKey
          );
          SELECT 1 AS n;
        END
        ELSE SELECT 0 AS n;
      `);
      if (Number(rs.recordset[0]?.n) === 1) migrated++;
    } catch {
      /* skip bad row */
    }
  }
  return { migrated };
}
