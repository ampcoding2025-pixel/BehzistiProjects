/**
 * Transaction step history and per-user step grants.
 * Stored in the PayDiskPanel app DB as dbo.TrxSteps.
 */
import { ensureAppSchema, getAppPool, getAppSql } from "@/lib/db/app-db";
import { ensurePanelAuthSchema } from "@/lib/auth/panel-store";
import { ensureActiveTarget, getReadPool, getSqlTypes } from "@/lib/db/pool";
import {
  firstGrantedStep,
  isKnownStep,
  stepHasRight,
  stepLabel,
  type StepFamily,
  type StepRightId,
  type TrxStepKind,
} from "@/lib/wizard/step-actions";

export type StepGrant = {
  family: StepFamily;
  stepId: string;
  canRead: boolean;
  canWrite: boolean;
  canCreate: boolean;
  canApprove: boolean;
  canDownloadDiskette: boolean;
  canDownloadDraft: boolean;
  canObserve: boolean;
  canCancel: boolean;
};

const STEP_RIGHT_COLUMNS: Array<{ column: string; key: StepRightId }> = [
  { column: "CanCreate", key: "canCreate" },
  { column: "CanApprove", key: "canApprove" },
  { column: "CanDownloadDiskette", key: "canDownloadDiskette" },
  { column: "CanDownloadDraft", key: "canDownloadDraft" },
  { column: "CanObserve", key: "canObserve" },
  { column: "CanCancel", key: "canCancel" },
];

function bitOn(value: unknown): boolean {
  return value === true || Number(value) === 1;
}

export function grantHasAnyRight(grant: StepGrant): boolean {
  return STEP_RIGHT_COLUMNS.some((item) => grant[item.key]);
}

export function emptyStepGrant(family: StepFamily, stepId: string): StepGrant {
  return {
    family,
    stepId,
    canRead: false,
    canWrite: false,
    canCreate: false,
    canApprove: false,
    canDownloadDiskette: false,
    canDownloadDraft: false,
    canObserve: false,
    canCancel: false,
  };
}

export type TrxStepRow = {
  id: number;
  family: StepFamily;
  transactionId: number;
  stepId: string;
  kind: TrxStepKind;
  actionName: string;
  actor: string | null;
  at: string;
  detail: string | null;
  currentStep: string | null;
};

let schemaReady: Promise<void> | null = null;
let backfillReady: Promise<void> | null = null;

export async function ensureTrxStepsSchema(): Promise<void> {
  if (!schemaReady) {
    schemaReady = (async () => {
      await ensureAppSchema();
      const pool = await getAppPool();
      await pool.request().query(`
        IF OBJECT_ID(N'dbo.TrxSteps', N'U') IS NULL
        BEGIN
          CREATE TABLE dbo.TrxSteps (
            Id bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_TrxSteps PRIMARY KEY,
            Family nvarchar(20) NOT NULL,
            TransactionId int NOT NULL,
            StepId nvarchar(40) NOT NULL,
            Kind nvarchar(20) NOT NULL,
            ActionName nvarchar(80) NOT NULL,
            Actor nvarchar(100) NULL,
            At datetime2 NOT NULL CONSTRAINT DF_TrxSteps_At DEFAULT (SYSUTCDATETIME()),
            Detail nvarchar(max) NULL,
            CurrentStep nvarchar(40) NULL
          );
          CREATE INDEX IX_TrxSteps_TxnAt
            ON dbo.TrxSteps (Family, TransactionId, At DESC);
          CREATE INDEX IX_TrxSteps_Status
            ON dbo.TrxSteps (Family, Kind, CurrentStep, TransactionId);
        END
        IF NOT EXISTS (
          SELECT 1 FROM sys.indexes
          WHERE name = N'UX_TrxSteps_Current'
            AND object_id = OBJECT_ID(N'dbo.TrxSteps')
        )
          CREATE UNIQUE INDEX UX_TrxSteps_Current
            ON dbo.TrxSteps (Family, TransactionId)
            WHERE Kind = N'status';

        IF OBJECT_ID(N'dbo.PanelUserStepGrant', N'U') IS NULL
        BEGIN
          CREATE TABLE dbo.PanelUserStepGrant (
            Id bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_PanelUserStepGrant PRIMARY KEY,
            Username nvarchar(100) NOT NULL,
            Family nvarchar(20) NOT NULL,
            StepId nvarchar(40) NOT NULL,
            CanRead bit NOT NULL CONSTRAINT DF_PanelUserStepGrant_Read DEFAULT (1),
            CanWrite bit NOT NULL CONSTRAINT DF_PanelUserStepGrant_Write DEFAULT (0),
            CanCreate bit NOT NULL CONSTRAINT DF_PanelUserStepGrant_Create DEFAULT (0),
            CanApprove bit NOT NULL CONSTRAINT DF_PanelUserStepGrant_Approve DEFAULT (0),
            CanDownloadDiskette bit NOT NULL CONSTRAINT DF_PanelUserStepGrant_Disk DEFAULT (0),
            CanDownloadDraft bit NOT NULL CONSTRAINT DF_PanelUserStepGrant_Draft DEFAULT (0),
            CanObserve bit NOT NULL CONSTRAINT DF_PanelUserStepGrant_Observe DEFAULT (0),
            CanCancel bit NOT NULL CONSTRAINT DF_PanelUserStepGrant_Cancel DEFAULT (0),
            CONSTRAINT UQ_PanelUserStepGrant UNIQUE (Username, Family, StepId)
          );
          CREATE INDEX IX_PanelUserStepGrant_User
            ON dbo.PanelUserStepGrant (Username);
        END
        IF COL_LENGTH(N'dbo.PanelUserStepGrant', N'CanCreate') IS NULL
          ALTER TABLE dbo.PanelUserStepGrant ADD CanCreate bit NOT NULL CONSTRAINT DF_PanelUserStepGrant_Create DEFAULT (0);
        IF COL_LENGTH(N'dbo.PanelUserStepGrant', N'CanApprove') IS NULL
          ALTER TABLE dbo.PanelUserStepGrant ADD CanApprove bit NOT NULL CONSTRAINT DF_PanelUserStepGrant_Approve DEFAULT (0);
        IF COL_LENGTH(N'dbo.PanelUserStepGrant', N'CanDownloadDiskette') IS NULL
          ALTER TABLE dbo.PanelUserStepGrant ADD CanDownloadDiskette bit NOT NULL CONSTRAINT DF_PanelUserStepGrant_Disk DEFAULT (0);
        IF COL_LENGTH(N'dbo.PanelUserStepGrant', N'CanDownloadDraft') IS NULL
          ALTER TABLE dbo.PanelUserStepGrant ADD CanDownloadDraft bit NOT NULL CONSTRAINT DF_PanelUserStepGrant_Draft DEFAULT (0);
        IF COL_LENGTH(N'dbo.PanelUserStepGrant', N'CanObserve') IS NULL
          ALTER TABLE dbo.PanelUserStepGrant ADD CanObserve bit NOT NULL CONSTRAINT DF_PanelUserStepGrant_Observe DEFAULT (0);
        IF COL_LENGTH(N'dbo.PanelUserStepGrant', N'CanCancel') IS NULL
          ALTER TABLE dbo.PanelUserStepGrant ADD CanCancel bit NOT NULL CONSTRAINT DF_PanelUserStepGrant_Cancel DEFAULT (0);

        IF OBJECT_ID(N'dbo.PanelUserStepGrant', N'U') IS NOT NULL
        BEGIN
          DECLARE @map TABLE (OldId nvarchar(40) NOT NULL, NewId nvarchar(40) NOT NULL);
          INSERT INTO @map (OldId, NewId) VALUES
            (N'define', N'type'),
            (N'payList', N'report'),
            (N'pairSync', N'report'),
            (N'bankPrep', N'moheb'),
            (N'finalApprove', N'moheb'),
            (N'approve', N'letterSend'),
            (N'postPay', N'readyPay');

          UPDATE newer SET
            CanRead = CASE WHEN newer.CanRead = 1 OR older.CanRead = 1 THEN 1 ELSE 0 END,
            CanWrite = CASE WHEN newer.CanWrite = 1 OR older.CanWrite = 1 THEN 1 ELSE 0 END,
            CanCreate = CASE WHEN newer.CanCreate = 1 OR older.CanCreate = 1 THEN 1 ELSE 0 END,
            CanApprove = CASE WHEN newer.CanApprove = 1 OR older.CanApprove = 1 THEN 1 ELSE 0 END,
            CanDownloadDiskette = CASE WHEN newer.CanDownloadDiskette = 1 OR older.CanDownloadDiskette = 1 THEN 1 ELSE 0 END,
            CanDownloadDraft = CASE WHEN newer.CanDownloadDraft = 1 OR older.CanDownloadDraft = 1 THEN 1 ELSE 0 END,
            CanObserve = CASE WHEN newer.CanObserve = 1 OR older.CanObserve = 1 THEN 1 ELSE 0 END,
            CanCancel = CASE WHEN newer.CanCancel = 1 OR older.CanCancel = 1 THEN 1 ELSE 0 END
          FROM dbo.PanelUserStepGrant newer
          INNER JOIN dbo.PanelUserStepGrant older
            ON LOWER(older.Username) = LOWER(newer.Username)
           AND older.Family = newer.Family
          INNER JOIN @map m ON older.StepId = m.OldId AND newer.StepId = m.NewId
          WHERE newer.Family = N'mostamari';

          DELETE older
          FROM dbo.PanelUserStepGrant older
          INNER JOIN @map m ON older.StepId = m.OldId
          INNER JOIN dbo.PanelUserStepGrant newer
            ON LOWER(newer.Username) = LOWER(older.Username)
           AND newer.Family = older.Family
           AND newer.StepId = m.NewId
          WHERE older.Family = N'mostamari';

          ;WITH ranked AS (
            SELECT g.Id, m.NewId,
              ROW_NUMBER() OVER (
                PARTITION BY LOWER(g.Username), g.Family, m.NewId
                ORDER BY g.Id
              ) AS rn
            FROM dbo.PanelUserStepGrant g
            INNER JOIN @map m ON g.StepId = m.OldId
            WHERE g.Family = N'mostamari'
          )
          UPDATE g SET StepId = ranked.NewId
          FROM dbo.PanelUserStepGrant g
          INNER JOIN ranked ON ranked.Id = g.Id
          WHERE ranked.rn = 1;

          UPDATE newer SET
            CanRead = CASE WHEN newer.CanRead = 1 OR older.CanRead = 1 THEN 1 ELSE 0 END,
            CanWrite = CASE WHEN newer.CanWrite = 1 OR older.CanWrite = 1 THEN 1 ELSE 0 END,
            CanCreate = CASE WHEN newer.CanCreate = 1 OR older.CanCreate = 1 THEN 1 ELSE 0 END,
            CanApprove = CASE WHEN newer.CanApprove = 1 OR older.CanApprove = 1 THEN 1 ELSE 0 END,
            CanDownloadDiskette = CASE WHEN newer.CanDownloadDiskette = 1 OR older.CanDownloadDiskette = 1 THEN 1 ELSE 0 END,
            CanDownloadDraft = CASE WHEN newer.CanDownloadDraft = 1 OR older.CanDownloadDraft = 1 THEN 1 ELSE 0 END,
            CanObserve = CASE WHEN newer.CanObserve = 1 OR older.CanObserve = 1 THEN 1 ELSE 0 END,
            CanCancel = CASE WHEN newer.CanCancel = 1 OR older.CanCancel = 1 THEN 1 ELSE 0 END
          FROM dbo.PanelUserStepGrant newer
          INNER JOIN dbo.PanelUserStepGrant older
            ON LOWER(older.Username) = LOWER(newer.Username)
           AND older.Family = newer.Family
          INNER JOIN @map m ON older.StepId = m.OldId AND newer.StepId = m.NewId
          WHERE newer.Family = N'mostamari';

          DELETE older
          FROM dbo.PanelUserStepGrant older
          INNER JOIN @map m ON older.StepId = m.OldId
          WHERE older.Family = N'mostamari';

          UPDATE dbo.TrxSteps SET StepId = m.NewId, CurrentStep = CASE WHEN CurrentStep = m.OldId THEN m.NewId ELSE CurrentStep END
          FROM dbo.TrxSteps t
          INNER JOIN @map m ON t.StepId = m.OldId OR t.CurrentStep = m.OldId
          WHERE t.Family = N'mostamari';
        END
      `);
    })().catch((err) => {
      schemaReady = null;
      throw err;
    });
  }
  await schemaReady;
}

function asFamily(raw: string): StepFamily {
  return raw === "mostamari" ? "mostamari" : "yarane";
}

export async function recordTrxStep(opts: {
  family: StepFamily;
  transactionId: number;
  stepId: string;
  kind: TrxStepKind;
  actionName: string;
  actor?: string | null;
  detail?: unknown;
  currentStep?: string | null;
}): Promise<void> {
  const trId = Math.floor(Number(opts.transactionId));
  if (!Number.isFinite(trId) || trId <= 0) return;
  try {
    await ensureTrxStepsSchema();
    const pool = await getAppPool();
    const sql = await getAppSql();
    const req = pool.request();
    req.input("family", sql.NVarChar, opts.family);
    req.input("trId", sql.Int, trId);
    req.input("stepId", sql.NVarChar, String(opts.stepId || "").slice(0, 40));
    req.input("kind", sql.NVarChar, opts.kind);
    req.input("action", sql.NVarChar, String(opts.actionName || "").slice(0, 80));
    req.input("actor", sql.NVarChar, (opts.actor || "").slice(0, 100) || null);
    req.input(
      "detail",
      sql.NVarChar,
      opts.detail == null
        ? null
        : typeof opts.detail === "string"
          ? opts.detail.slice(0, 4000)
          : JSON.stringify(opts.detail).slice(0, 4000),
    );
    req.input(
      "current",
      sql.NVarChar,
      (opts.currentStep || "").slice(0, 40) || null,
    );
    await req.query(`
      INSERT INTO dbo.TrxSteps
        (Family, TransactionId, StepId, Kind, ActionName, Actor, Detail, CurrentStep)
      VALUES
        (@family, @trId, @stepId, @kind, @action, @actor, @detail, @current)
    `);
    if (
      opts.kind === "write" ||
      opts.kind === "create" ||
      opts.kind === "update" ||
      opts.kind === "delete"
    ) {
      const { notifyGrantedStepAction } = await import("@/lib/lab/step-notifications");
      await notifyGrantedStepAction({
        family: opts.family,
        transactionId: trId,
        stepId: String(opts.stepId || ""),
        actionName: String(opts.actionName || ""),
        actor: opts.actor,
      });
    }
  } catch {
    /* history must not block the wizard */
  }
}

export async function setTrxCurrentStep(opts: {
  family: StepFamily;
  transactionId: number;
  stepId: string;
  actor?: string | null;
  detail?: unknown;
}): Promise<void> {
  const trId = Math.floor(Number(opts.transactionId));
  const stepId = String(opts.stepId || "").slice(0, 40);
  if (!Number.isFinite(trId) || trId <= 0 || !stepId) return;
  try {
    await ensureTrxStepsSchema();
    const pool = await getAppPool();
    const sql = await getAppSql();
    const req = pool.request();
    req.input("family", sql.NVarChar, opts.family);
    req.input("trId", sql.Int, trId);
    req.input("stepId", sql.NVarChar, stepId);
    req.input("actor", sql.NVarChar, (opts.actor || "").slice(0, 100) || null);
    req.input(
      "detail",
      sql.NVarChar,
      opts.detail == null
        ? null
        : typeof opts.detail === "string"
          ? opts.detail.slice(0, 4000)
          : JSON.stringify(opts.detail).slice(0, 4000),
    );
    const prevRs = await pool.request()
      .input("family", sql.NVarChar, opts.family)
      .input("trId", sql.Int, trId)
      .query(`
        SELECT TOP 1 CurrentStep
        FROM dbo.TrxSteps WITH (NOLOCK)
        WHERE Family = @family AND TransactionId = @trId AND Kind = N'status'
      `);
    const previousStep = String(
      (prevRs.recordset[0] as { CurrentStep?: string } | undefined)?.CurrentStep || "",
    );
    await req.query(`
      MERGE dbo.TrxSteps AS t
      USING (SELECT @family AS Family, @trId AS TransactionId) AS s
        ON t.Family = s.Family AND t.TransactionId = s.TransactionId AND t.Kind = N'status'
      WHEN MATCHED THEN
        UPDATE SET StepId = @stepId, CurrentStep = @stepId, ActionName = N'status',
                   Actor = @actor, At = SYSUTCDATETIME(), Detail = @detail
      WHEN NOT MATCHED THEN
        INSERT (Family, TransactionId, StepId, Kind, ActionName, Actor, Detail, CurrentStep)
        VALUES (@family, @trId, @stepId, N'status', N'status', @actor, @detail, @stepId);
    `);
    if (previousStep && previousStep !== stepId) {
      const { notifyGrantedStepChange } = await import("@/lib/lab/step-notifications");
      await notifyGrantedStepChange({
        family: opts.family,
        transactionId: trId,
        fromStep: previousStep,
        toStep: stepId,
        actor: opts.actor,
      });
    }
  } catch {
    /* status snapshot must not block the wizard */
  }
}

export async function listTrxStepHistory(
  family: StepFamily,
  transactionId: number,
  limit = 40,
): Promise<TrxStepRow[]> {
  const trId = Math.floor(Number(transactionId));
  if (!Number.isFinite(trId) || trId <= 0) return [];
  await ensureTrxStepsSchema();
  const pool = await getAppPool();
  const sql = await getAppSql();
  const req = pool.request();
  req.input("family", sql.NVarChar, family);
  req.input("trId", sql.Int, trId);
  req.input("limit", sql.Int, Math.min(200, Math.max(1, limit)));
  const rs = await req.query(`
    SELECT TOP (@limit)
      Id, Family, TransactionId, StepId, Kind, ActionName, Actor, At, Detail, CurrentStep
    FROM dbo.TrxSteps WITH (NOLOCK)
    WHERE Family = @family AND TransactionId = @trId AND Kind <> N'status'
    ORDER BY At DESC, Id DESC
  `);
  return (rs.recordset as Array<Record<string, unknown>>).map((row) => ({
    id: Number(row.Id),
    family: asFamily(String(row.Family || "")),
    transactionId: Number(row.TransactionId),
    stepId: String(row.StepId || ""),
    kind: String(row.Kind || "read") as TrxStepKind,
    actionName: String(row.ActionName || ""),
    actor: row.Actor == null ? null : String(row.Actor),
    at: row.At instanceof Date ? row.At.toISOString() : String(row.At || ""),
    detail: row.Detail == null ? null : String(row.Detail),
    currentStep: row.CurrentStep == null ? null : String(row.CurrentStep),
  }));
}

export async function listTransactionIdsForStep(
  family: StepFamily,
  stepId: string,
): Promise<number[]> {
  if (!isKnownStep(family, stepId)) return [];
  await ensureRecentTrxStepStatuses();
  await ensureTrxStepsSchema();
  const pool = await getAppPool();
  const sql = await getAppSql();
  const req = pool.request();
  req.input("family", sql.NVarChar, family);
  req.input("step", sql.NVarChar, stepId);
  const rs = await req.query(`
    SELECT TransactionId
    FROM dbo.TrxSteps WITH (NOLOCK)
    WHERE Family = @family AND Kind = N'status' AND CurrentStep = @step
  `);
  return (rs.recordset as Array<{ TransactionId: number }>)
    .map((row) => Number(row.TransactionId))
    .filter((id) => Number.isFinite(id) && id > 0);
}

async function writeCurrentSteps(
  family: StepFamily,
  rows: Array<{ id: number; stepId: string }>,
  actor: string,
): Promise<void> {
  if (!rows.length) return;
  await ensureTrxStepsSchema();
  const pool = await getAppPool();
  const safeActor = actor.replace(/'/g, "").slice(0, 100);
  for (let i = 0; i < rows.length; i += 150) {
    const chunk = rows.slice(i, i + 150);
    const values = chunk
      .map((row) => `(${Math.trunc(row.id)}, N'${row.stepId.replace(/'/g, "")}')`)
      .join(",");
    await pool.request().query(`
      MERGE dbo.TrxSteps AS t
      USING (VALUES ${values}) AS s(TransactionId, StepId)
        ON t.Family = N'${family}' AND t.TransactionId = s.TransactionId AND t.Kind = N'status'
      WHEN MATCHED THEN
        UPDATE SET StepId = s.StepId, CurrentStep = s.StepId, ActionName = N'status',
                   Actor = N'${safeActor}', At = SYSUTCDATETIME(), Detail = N'{"source":"last-two-months"}'
      WHEN NOT MATCHED THEN
        INSERT (Family, TransactionId, StepId, Kind, ActionName, Actor, Detail, CurrentStep)
        VALUES (N'${family}', s.TransactionId, s.StepId, N'status', N'status', N'${safeActor}', N'{"source":"last-two-months"}', s.StepId);
    `);
  }
}

export async function currentStepsFor(
  family: StepFamily,
  ids: number[],
): Promise<Map<number, string>> {
  const map = new Map<number, string>();
  const clean = [...new Set(ids.map((id) => Math.trunc(id)).filter((id) => id > 0))];
  if (!clean.length) return map;
  await ensureTrxStepsSchema();
  const pool = await getAppPool();
  const sql = await getAppSql();
  for (let i = 0; i < clean.length; i += 400) {
    const chunk = clean.slice(i, i + 400);
    const req = pool.request();
    req.input("family", sql.NVarChar, family);
    const rs = await req.query(`
      SELECT TransactionId, CurrentStep
      FROM dbo.TrxSteps WITH (NOLOCK)
      WHERE Family = @family AND Kind = N'status'
        AND TransactionId IN (${chunk.join(",")})
    `);
    for (const row of rs.recordset as Array<{ TransactionId: number; CurrentStep: string }>) {
      map.set(Number(row.TransactionId), String(row.CurrentStep || ""));
    }
  }
  return map;
}

export async function listUserStepGrants(username: string): Promise<StepGrant[]> {
  const uid = username.trim();
  if (!uid) return [];
  await ensureTrxStepsSchema();
  const pool = await getAppPool();
  const sql = await getAppSql();
  const req = pool.request();
  req.input("username", sql.NVarChar, uid);
  const rs = await req.query(`
    SELECT Family, StepId, CanRead, CanWrite,
           CanCreate, CanApprove, CanDownloadDiskette, CanDownloadDraft, CanObserve, CanCancel
    FROM dbo.PanelUserStepGrant WITH (NOLOCK)
    WHERE LOWER(Username) = LOWER(@username)
  `);
  return (rs.recordset as Array<Record<string, unknown>>)
    .map((row) => ({
      family: asFamily(String(row.Family || "")),
      stepId: String(row.StepId || ""),
      canRead: !(row.CanRead === false || Number(row.CanRead) === 0),
      canWrite: bitOn(row.CanWrite),
      canCreate: bitOn(row.CanCreate),
      canApprove: bitOn(row.CanApprove),
      canDownloadDiskette: bitOn(row.CanDownloadDiskette),
      canDownloadDraft: bitOn(row.CanDownloadDraft),
      canObserve: bitOn(row.CanObserve),
      canCancel: bitOn(row.CanCancel),
    }))
    .filter(
      (row) =>
        isKnownStep(row.family, row.stepId) &&
        (row.canRead || row.canWrite || grantHasAnyRight(row)),
    );
}

export async function replaceUserStepGrants(
  username: string,
  grants: StepGrant[],
): Promise<void> {
  const uid = username.trim();
  if (!uid) throw new Error("نام کاربری نامعتبر");
  await ensureTrxStepsSchema();
  const pool = await getAppPool();
  const sql = await getAppSql();
  const del = pool.request();
  del.input("username", sql.NVarChar, uid);
  await del.query(`DELETE FROM dbo.PanelUserStepGrant WHERE LOWER(Username) = LOWER(@username)`);
  const clean = grants.filter(
    (grant) =>
      isKnownStep(grant.family, grant.stepId) &&
      (grant.canRead || grant.canWrite || grantHasAnyRight(grant)),
  );
  for (const grant of clean) {
    const req = pool.request();
    req.input("username", sql.NVarChar, uid);
    req.input("family", sql.NVarChar, grant.family);
    req.input("stepId", sql.NVarChar, grant.stepId);
    const anyRight = grantHasAnyRight(grant);
    req.input("canRead", sql.Int, grant.canRead || grant.canWrite || anyRight ? 1 : 0);
    req.input("canWrite", sql.Int, grant.canWrite || grant.canCreate || grant.canApprove || grant.canCancel ? 1 : 0);
    req.input("canCreate", sql.Int, grant.canCreate ? 1 : 0);
    req.input("canApprove", sql.Int, grant.canApprove ? 1 : 0);
    req.input("canDownloadDiskette", sql.Int, grant.canDownloadDiskette ? 1 : 0);
    req.input("canDownloadDraft", sql.Int, grant.canDownloadDraft ? 1 : 0);
    req.input("canObserve", sql.Int, grant.canObserve ? 1 : 0);
    req.input("canCancel", sql.Int, grant.canCancel ? 1 : 0);
    await req.query(`
      INSERT INTO dbo.PanelUserStepGrant
        (Username, Family, StepId, CanRead, CanWrite, CanCreate, CanApprove, CanDownloadDiskette, CanDownloadDraft, CanObserve, CanCancel)
      VALUES
        (@username, @family, @stepId, @canRead, @canWrite, @canCreate, @canApprove, @canDownloadDiskette, @canDownloadDraft, @canObserve, @canCancel)
    `);
  }
}

export async function assignedStepFor(
  username: string,
  role: string,
  family: StepFamily,
): Promise<string> {
  if (role === "admin") return "";
  const grants = await listUserStepGrants(username).catch(() => [] as StepGrant[]);
  const steps = grants
    .filter(
      (grant) =>
        grant.family === family &&
        (grant.canRead || grant.canWrite || grantHasAnyRight(grant)),
    )
    .map((grant) => grant.stepId);
  return firstGrantedStep(family, steps);
}

export async function stepAccessDenied(opts: {
  username: string;
  role: string;
  family: StepFamily;
  stepId: string;
  mode: "read" | "write";
}): Promise<string | null> {
  try {
    await assertStepAccess(opts);
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : "دسترسی این مرحله مجاز نیست";
  }
}

export async function assertStepAccess(opts: {
  username: string;
  role: string;
  family: StepFamily;
  stepId: string;
  mode: "read" | "write";
}): Promise<void> {
  if (opts.role === "admin") return;
  const grants = await listUserStepGrants(opts.username);
  const familyGrants = grants.filter((grant) => grant.family === opts.family);
  if (!familyGrants.length) return;
  const hit = familyGrants.find((grant) => grant.stepId === opts.stepId);
  const allowed =
    !!hit &&
    (opts.mode === "read"
      ? hit.canRead || hit.canWrite || hit.canObserve || grantHasAnyRight(hit)
      : hit.canWrite || hit.canCreate || hit.canApprove || hit.canCancel);
  if (!allowed) {
    const label = stepLabel(opts.family, opts.stepId);
    throw new Error(
      opts.mode === "write"
        ? `نوشتن مرحله «${label}» برای این کاربر مجاز نیست`
        : `مشاهده مرحله «${label}» برای این کاربر مجاز نیست`,
    );
  }
}

export async function stepRightDenied(opts: {
  username: string;
  role: string;
  family: StepFamily;
  stepId: string;
  right: StepRightId;
}): Promise<string | null> {
  if (opts.role === "admin") return null;
  if (!stepHasRight(opts.family, opts.stepId, opts.right)) return null;
  const grants = await listUserStepGrants(opts.username).catch(() => [] as StepGrant[]);
  const familyGrants = grants.filter((grant) => grant.family === opts.family);
  if (!familyGrants.length) return null;
  if (!familyGrants.some((grant) => grantHasAnyRight(grant))) return null;
  const hit = familyGrants.find((grant) => grant.stepId === opts.stepId);
  if (hit?.[opts.right]) return null;
  const label = stepLabel(opts.family, opts.stepId);
  return `دسترسی این حق در مرحله «${label}» برای این کاربر مجاز نیست`;
}

export async function familyRightDenied(opts: {
  username: string;
  role: string;
  family: StepFamily;
  right: StepRightId;
}): Promise<string | null> {
  if (opts.role === "admin") return null;
  const grants = await listUserStepGrants(opts.username).catch(() => [] as StepGrant[]);
  const familyGrants = grants.filter((grant) => grant.family === opts.family);
  if (!familyGrants.length || !familyGrants.some((grant) => grantHasAnyRight(grant))) {
    return null;
  }
  if (familyGrants.some((grant) => grant[opts.right])) return null;
  return "این حق برای مراحل واگذارشده به این کاربر فعال نیست";
}

export function mergeStepRights<T extends {
  canCreate: boolean;
  canApprove: boolean;
  canDownloadDiskette: boolean;
  canDownloadDraft: boolean;
  canObserve: boolean;
  canCancel?: boolean;
}>(access: T, grants: StepGrant[], family?: StepFamily): T {
  const scoped = family ? grants.filter((grant) => grant.family === family) : grants;
  if (!scoped.length || !scoped.some((grant) => grantHasAnyRight(grant))) return access;
  return {
    ...access,
    canCreate: scoped.some((grant) => grant.canCreate),
    canApprove: scoped.some((grant) => grant.canApprove),
    canDownloadDiskette: scoped.some((grant) => grant.canDownloadDiskette),
    canDownloadDraft: scoped.some((grant) => grant.canDownloadDraft),
    canObserve: scoped.some((grant) => grant.canObserve) || access.canObserve,
    canCancel: scoped.some((grant) => grant.canCancel),
  };
}

type InferBits = {
  id: number;
  hasDraft: boolean;
  hasLive: boolean;
  approved: boolean;
  preprocess: boolean;
  sayah: boolean;
  moheb: boolean;
  zihesabApproved: boolean;
  bank: boolean;
};

function inferYaraneStep(bits: InferBits): string {
  if (bits.hasLive || bits.approved) {
    if (!bits.zihesabApproved) return "zihesab";
    return bits.bank ? "readyPay" : "letterSend";
  }
  if (bits.hasDraft) return bits.moheb ? "moheb" : "report";
  if (bits.sayah) return "calculate";
  if (bits.preprocess) return "sayahMatch";
  return "shebaPreprocess";
}

function inferMostamariStep(bits: InferBits): string {
  if (bits.hasLive || bits.approved) {
    if (!bits.zihesabApproved) return "zihesab";
    return bits.bank ? "readyPay" : "letterSend";
  }
  if (bits.hasDraft) return bits.moheb ? "moheb" : "report";
  if (bits.sayah) return "calculate";
  if (bits.preprocess) return "sayahMatch";
  return "shebaPreprocess";
}

async function loadSaveFlags(
  family: StepFamily,
  ids: number[],
): Promise<Map<number, { preprocess: boolean; sayah: boolean; zihesab: boolean; zihesabRow: boolean }>> {
  const map = new Map<number, { preprocess: boolean; sayah: boolean; zihesab: boolean; zihesabRow: boolean }>();
  for (const id of ids) {
    map.set(id, { preprocess: false, sayah: false, zihesab: true, zihesabRow: false });
  }
  if (!ids.length) return map;
  await ensureTrxStepsSchema();
  const pool = await getAppPool();
  const sql = await getAppSql();
  for (let i = 0; i < ids.length; i += 400) {
    const chunk = ids.slice(i, i + 400);
    const req = pool.request();
    req.input("family", sql.NVarChar, family);
    const saves = await req.query(`
      SELECT TransactionId, Kind
      FROM dbo.ShebaReviewSave WITH (NOLOCK)
      WHERE Family = @family AND TransactionId IN (${chunk.join(",")})
    `).catch(() => ({ recordset: [] as Array<Record<string, unknown>> }));
    for (const row of saves.recordset as Array<{ TransactionId: number; Kind: string }>) {
      const cur = map.get(Number(row.TransactionId));
      if (!cur) continue;
      if (String(row.Kind) === "preprocess") cur.preprocess = true;
      if (String(row.Kind) === "sayah") cur.sayah = true;
    }
    const zi = await pool.request().input("family", sql.NVarChar, family).query(`
      SELECT TransactionId, ApprovedAt
      FROM dbo.DisketteZihesabApproval WITH (NOLOCK)
      WHERE Family = @family AND TransactionId IN (${chunk.join(",")})
    `).catch(() => ({ recordset: [] as Array<Record<string, unknown>> }));
    for (const row of zi.recordset as Array<{ TransactionId: number; ApprovedAt: Date | null }>) {
      const cur = map.get(Number(row.TransactionId));
      if (!cur) continue;
      cur.zihesabRow = true;
      cur.zihesab = row.ApprovedAt != null;
    }
  }
  return map;
}

async function loadMohebIds(family: StepFamily, ids: number[]): Promise<Set<number>> {
  const found = new Set<number>();
  if (!ids.length) return found;
  const pool = await getReadPool();
  for (let i = 0; i < ids.length; i += 400) {
    const chunk = ids.slice(i, i + 400);
    const rs = await pool.request().query(`
      SELECT DISTINCT TransactionId
      FROM dbo.PayedMohebReturn WITH (NOLOCK)
      WHERE Family = N'${family}' AND TransactionId IN (${chunk.join(",")})
    `).catch(() => ({ recordset: [] as Array<{ TransactionId: number }> }));
    for (const row of rs.recordset as Array<{ TransactionId: number }>) {
      found.add(Number(row.TransactionId));
    }
  }
  return found;
}

async function backfillFamily(family: StepFamily): Promise<number> {
  await ensureActiveTarget();
  const pool = await getReadPool();
  const types = await getSqlTypes();
  const req = pool.request();
  req.timeout = 120_000;
  const rs =
    family === "yarane"
      ? await req.query(`
          SELECT t.Id,
            CASE WHEN EXISTS (
              SELECT 1 FROM dbo.PayedMakeOvers_Draft d WITH (NOLOCK) WHERE d.TransactionId = t.Id
            ) THEN 1 ELSE 0 END AS HasDraft,
            CASE WHEN EXISTS (
              SELECT 1 FROM dbo.PayedMakeOvers p WITH (NOLOCK) WHERE p.TransactionId = t.Id
            ) THEN 1 ELSE 0 END AS HasLive,
            CASE WHEN t.Key2 IS NOT NULL AND LTRIM(RTRIM(t.Key2)) <> N'' AND LTRIM(RTRIM(t.Key2)) <> N'0'
              THEN 1 ELSE 0 END AS Approved,
            CASE WHEN t.Key3 IS NOT NULL AND LTRIM(RTRIM(t.Key3)) <> N'' AND LTRIM(RTRIM(t.Key3)) <> N'0'
              THEN 1 ELSE 0 END AS Bank
          FROM dbo.MakeOverTransactions t WITH (NOLOCK)
          WHERE COALESCE(t.RegistrationDateTime, t.Date) >= DATEADD(month, -2, GETDATE())
        `)
      : await req.query(`
          SELECT t.Id,
            CASE WHEN EXISTS (
              SELECT 1 FROM dbo.PayedContinusPayment_Draft d WITH (NOLOCK) WHERE d.TransactionId = t.Id
            ) THEN 1 ELSE 0 END AS HasDraft,
            CASE WHEN EXISTS (
              SELECT 1 FROM dbo.PayedContinusPayment p WITH (NOLOCK) WHERE p.TransactionId = t.Id
            ) THEN 1 ELSE 0 END AS HasLive,
            CASE WHEN t.AcceptorUserId IS NOT NULL
              OR t.AcceptanceDateTime IS NOT NULL
              OR (t.Ky IS NOT NULL AND LTRIM(RTRIM(t.Ky)) <> N'' AND t.Ky <> N'CANCELLED')
              THEN 1 ELSE 0 END AS Approved,
            CASE WHEN (t.ExportToken IS NOT NULL AND t.ExportToken <> N'')
              OR (t.FileName IS NOT NULL AND t.FileName <> N'')
              THEN 1 ELSE 0 END AS Bank
          FROM dbo.PayedTransaction t WITH (NOLOCK)
          WHERE t.RegistrationDate >= DATEADD(month, -2, GETDATE())
        `);
  void types;
  const rows = rs.recordset as Array<Record<string, unknown>>;
  const ids = rows.map((row) => Number(row.Id)).filter((id) => id > 0);
  const flags = await loadSaveFlags(family, ids);
  const moheb = await loadMohebIds(family, ids);
  const snapshots: Array<{ id: number; stepId: string }> = [];
  for (const row of rows) {
    const id = Number(row.Id);
    const flag = flags.get(id) || {
      preprocess: false,
      sayah: false,
      zihesab: true,
      zihesabRow: false,
    };
    const bits: InferBits = {
      id,
      hasDraft: Number(row.HasDraft) === 1,
      hasLive: Number(row.HasLive) === 1,
      approved: Number(row.Approved) === 1,
      preprocess: flag.preprocess,
      sayah: flag.sayah,
      moheb: moheb.has(id),
      zihesabApproved: flag.zihesabRow ? flag.zihesab : true,
      bank: Number(row.Bank) === 1,
    };
    const step = family === "yarane" ? inferYaraneStep(bits) : inferMostamariStep(bits);
    if (id > 0 && isKnownStep(family, step)) snapshots.push({ id, stepId: step });
  }
  await writeCurrentSteps(family, snapshots, "backfill");
  return snapshots.length;
}

export async function ensureRecentTrxStepStatuses(): Promise<void> {
  if (!backfillReady) {
    backfillReady = (async () => {
      await ensureTrxStepsSchema();
      await ensurePanelAuthSchema();
      const pool = await getAppPool();
      const existing = await pool.request().query(`
        SELECT TOP 1 [Key] FROM dbo.AppSetting WITH (NOLOCK)
        WHERE [Key] = N'trxsteps.backfill.v1'
      `);
      if (existing.recordset.length) return;
      await backfillFamily("yarane");
      await backfillFamily("mostamari");
      await pool.request().query(`
        MERGE dbo.AppSetting AS t
        USING (SELECT N'trxsteps.backfill.v1' AS [Key]) AS s
          ON t.[Key] = s.[Key]
        WHEN MATCHED THEN
          UPDATE SET ValueJson = N'"done"', UpdatedAt = SYSUTCDATETIME(), UpdatedBy = N'backfill'
        WHEN NOT MATCHED THEN
          INSERT ([Key], ValueJson, UpdatedBy)
          VALUES (N'trxsteps.backfill.v1', N'"done"', N'backfill');
      `);
    })().catch((err) => {
      backfillReady = null;
      throw err;
    });
  }
  await backfillReady;
}

export async function refreshTrxStepStatus(
  family: StepFamily,
  transactionId: number,
  actor?: string | null,
): Promise<string> {
  const trId = Math.floor(Number(transactionId));
  if (!Number.isFinite(trId) || trId <= 0) return "";
  await ensureActiveTarget();
  const pool = await getReadPool();
  const sql = await getSqlTypes();
  const req = pool.request();
  req.input("id", sql.Int, trId);
  const rs =
    family === "yarane"
      ? await req.query(`
          SELECT
            CASE WHEN EXISTS (SELECT 1 FROM dbo.PayedMakeOvers_Draft d WITH (NOLOCK) WHERE d.TransactionId = @id) THEN 1 ELSE 0 END AS HasDraft,
            CASE WHEN EXISTS (SELECT 1 FROM dbo.PayedMakeOvers p WITH (NOLOCK) WHERE p.TransactionId = @id) THEN 1 ELSE 0 END AS HasLive,
            CASE WHEN t.Key2 IS NOT NULL AND LTRIM(RTRIM(t.Key2)) <> N'' AND LTRIM(RTRIM(t.Key2)) <> N'0' THEN 1 ELSE 0 END AS Approved,
            CASE WHEN t.Key3 IS NOT NULL AND LTRIM(RTRIM(t.Key3)) <> N'' AND LTRIM(RTRIM(t.Key3)) <> N'0' THEN 1 ELSE 0 END AS Bank
          FROM dbo.MakeOverTransactions t WITH (NOLOCK)
          WHERE t.Id = @id
        `)
      : await req.query(`
          SELECT
            CASE WHEN EXISTS (SELECT 1 FROM dbo.PayedContinusPayment_Draft d WITH (NOLOCK) WHERE d.TransactionId = @id) THEN 1 ELSE 0 END AS HasDraft,
            CASE WHEN EXISTS (SELECT 1 FROM dbo.PayedContinusPayment p WITH (NOLOCK) WHERE p.TransactionId = @id) THEN 1 ELSE 0 END AS HasLive,
            CASE WHEN t.AcceptorUserId IS NOT NULL OR t.AcceptanceDateTime IS NOT NULL
              OR (t.Ky IS NOT NULL AND LTRIM(RTRIM(t.Ky)) <> N'' AND t.Ky <> N'CANCELLED') THEN 1 ELSE 0 END AS Approved,
            CASE WHEN (t.ExportToken IS NOT NULL AND t.ExportToken <> N'') OR (t.FileName IS NOT NULL AND t.FileName <> N'') THEN 1 ELSE 0 END AS Bank
          FROM dbo.PayedTransaction t WITH (NOLOCK)
          WHERE t.Id = @id
        `);
  const row = rs.recordset[0] as Record<string, unknown> | undefined;
  if (!row) return "";
  const flags = await loadSaveFlags(family, [trId]);
  const moheb = await loadMohebIds(family, [trId]);
  const flag = flags.get(trId)!;
  const bits: InferBits = {
    id: trId,
    hasDraft: Number(row.HasDraft) === 1,
    hasLive: Number(row.HasLive) === 1,
    approved: Number(row.Approved) === 1,
    preprocess: flag.preprocess,
    sayah: flag.sayah,
    moheb: moheb.has(trId),
    zihesabApproved: flag.zihesabRow ? flag.zihesab : true,
    bank: Number(row.Bank) === 1,
  };
  const step = family === "yarane" ? inferYaraneStep(bits) : inferMostamariStep(bits);
  await setTrxCurrentStep({ family, transactionId: trId, stepId: step, actor });
  return step;
}

export async function markTrxDeleted(
  family: StepFamily,
  transactionId: number,
  actor?: string | null,
): Promise<void> {
  await recordTrxStep({
    family,
    transactionId,
    stepId: "cancel",
    kind: "delete",
    actionName: "cancel",
    actor,
  });
  try {
    await ensureTrxStepsSchema();
    const pool = await getAppPool();
    const sql = await getAppSql();
    const req = pool.request();
    req.input("family", sql.NVarChar, family);
    req.input("trId", sql.Int, transactionId);
    await req.query(`
      DELETE FROM dbo.TrxSteps
      WHERE Family = @family AND TransactionId = @trId AND Kind = N'status'
    `);
  } catch {
    /* ignore */
  }
}
