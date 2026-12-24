/**
 * Step-change notifications for users granted the affected wizard step.
 */
import { ensureAppSchema, getAppPool, getAppSql } from "@/lib/db/app-db";
import { stepLabel, type StepFamily } from "@/lib/wizard/step-actions";

export type StepNotification = {
  id: number;
  username: string;
  family: StepFamily;
  transactionId: number;
  fromStep: string;
  toStep: string;
  reason: "arrived" | "left" | "acted";
  actor: string | null;
  at: string;
  readAt: string | null;
  title: string;
};

let schemaReady: Promise<void> | null = null;

export async function ensureStepNotificationSchema(): Promise<void> {
  if (!schemaReady) {
    schemaReady = (async () => {
      await ensureAppSchema();
      const pool = await getAppPool();
      await pool.request().query(`
        IF OBJECT_ID(N'dbo.PanelNotification', N'U') IS NULL
        BEGIN
          CREATE TABLE dbo.PanelNotification (
            Id bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_PanelNotification PRIMARY KEY,
            Username nvarchar(100) NOT NULL,
            Family nvarchar(20) NOT NULL,
            TransactionId int NOT NULL,
            FromStep nvarchar(40) NOT NULL,
            ToStep nvarchar(40) NOT NULL,
            Reason nvarchar(20) NOT NULL,
            Actor nvarchar(100) NULL,
            At datetime2 NOT NULL CONSTRAINT DF_PanelNotification_At DEFAULT (SYSUTCDATETIME()),
            ReadAt datetime2 NULL
          );
          CREATE INDEX IX_PanelNotification_UserAt
            ON dbo.PanelNotification (Username, At DESC);
          CREATE INDEX IX_PanelNotification_UserUnread
            ON dbo.PanelNotification (Username, ReadAt, At DESC);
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

function titleFor(row: {
  family: StepFamily;
  transactionId: number;
  fromStep: string;
  toStep: string;
  reason: "arrived" | "left" | "acted";
}): string {
  const family = row.family === "mostamari" ? "مستمری" : "یارانه";
  const fromLabel = stepLabel(row.family, row.fromStep);
  const toLabel = stepLabel(row.family, row.toStep);
  if (row.reason === "acted") {
    const action = String(row.toStep || "").trim();
    return action
      ? `${family} #${row.transactionId} در مرحله «${fromLabel}» اقدام «${action}» انجام شد`
      : `${family} #${row.transactionId} در مرحله «${fromLabel}» اقدام شد`;
  }
  if (row.reason === "left") {
    return `${family} #${row.transactionId} از مرحله «${fromLabel}» خارج شد و به «${toLabel}» رفت`;
  }
  return `${family} #${row.transactionId} از «${fromLabel}» به مرحله «${toLabel}» رسید`;
}

export async function notifyGrantedStepChange(opts: {
  family: StepFamily;
  transactionId: number;
  fromStep: string;
  toStep: string;
  actor?: string | null;
}): Promise<void> {
  const trId = Math.floor(Number(opts.transactionId));
  const fromStep = String(opts.fromStep || "").slice(0, 40);
  const toStep = String(opts.toStep || "").slice(0, 40);
  if (!Number.isFinite(trId) || trId <= 0 || !fromStep || !toStep || fromStep === toStep) {
    return;
  }
  try {
    await ensureStepNotificationSchema();
    const pool = await getAppPool();
    const sql = await getAppSql();
    const req = pool.request();
    req.input("family", sql.NVarChar, opts.family);
    req.input("fromStep", sql.NVarChar, fromStep);
    req.input("toStep", sql.NVarChar, toStep);
    req.input("actor", sql.NVarChar, (opts.actor || "").slice(0, 100));
    const rs = await req.query(`
      SELECT DISTINCT g.Username, g.StepId
      FROM dbo.PanelUserStepGrant g WITH (NOLOCK)
      INNER JOIN dbo.PanelUser u WITH (NOLOCK)
        ON LOWER(u.Username) = LOWER(g.Username)
      WHERE g.Family = @family
        AND g.StepId IN (@fromStep, @toStep)
        AND ISNULL(u.IsEnabled, 1) = 1
        AND (
          g.CanRead = 1 OR g.CanWrite = 1 OR g.CanCreate = 1 OR g.CanApprove = 1
          OR g.CanDownloadDiskette = 1 OR g.CanDownloadDraft = 1
          OR g.CanObserve = 1 OR g.CanCancel = 1
        )
        AND (@actor = N'' OR LOWER(g.Username) <> LOWER(@actor))
    `);
    const byUser = new Map<string, Set<string>>();
    for (const row of rs.recordset as Array<{ Username: string; StepId: string }>) {
      const username = String(row.Username || "").trim();
      if (!username) continue;
      const steps = byUser.get(username) || new Set<string>();
      steps.add(String(row.StepId || ""));
      byUser.set(username, steps);
    }
    for (const [username, steps] of byUser) {
      const reason: "arrived" | "left" = steps.has(toStep) ? "arrived" : "left";
      const ins = pool.request();
      ins.input("username", sql.NVarChar, username);
      ins.input("family", sql.NVarChar, opts.family);
      ins.input("trId", sql.Int, trId);
      ins.input("fromStep", sql.NVarChar, fromStep);
      ins.input("toStep", sql.NVarChar, toStep);
      ins.input("reason", sql.NVarChar, reason);
      ins.input("actor", sql.NVarChar, (opts.actor || "").slice(0, 100) || null);
      await ins.query(`
        INSERT INTO dbo.PanelNotification
          (Username, Family, TransactionId, FromStep, ToStep, Reason, Actor)
        VALUES
          (@username, @family, @trId, @fromStep, @toStep, @reason, @actor)
      `);
    }
  } catch {
    /* notification must not block the wizard */
  }
}

export async function notifyGrantedStepAction(opts: {
  family: StepFamily;
  transactionId: number;
  stepId: string;
  actionName: string;
  actor?: string | null;
}): Promise<void> {
  const trId = Math.floor(Number(opts.transactionId));
  const stepId = String(opts.stepId || "").slice(0, 40);
  const actionName = String(opts.actionName || "").slice(0, 40);
  if (!Number.isFinite(trId) || trId <= 0 || !stepId) return;
  try {
    await ensureStepNotificationSchema();
    const pool = await getAppPool();
    const sql = await getAppSql();
    const req = pool.request();
    req.input("family", sql.NVarChar, opts.family);
    req.input("stepId", sql.NVarChar, stepId);
    req.input("actor", sql.NVarChar, (opts.actor || "").slice(0, 100));
    const rs = await req.query(`
      SELECT DISTINCT g.Username
      FROM dbo.PanelUserStepGrant g WITH (NOLOCK)
      INNER JOIN dbo.PanelUser u WITH (NOLOCK)
        ON LOWER(u.Username) = LOWER(g.Username)
      WHERE g.Family = @family
        AND g.StepId = @stepId
        AND ISNULL(u.IsEnabled, 1) = 1
        AND (
          g.CanRead = 1 OR g.CanWrite = 1 OR g.CanCreate = 1 OR g.CanApprove = 1
          OR g.CanDownloadDiskette = 1 OR g.CanDownloadDraft = 1
          OR g.CanObserve = 1 OR g.CanCancel = 1
        )
        AND (@actor = N'' OR LOWER(g.Username) <> LOWER(@actor))
    `);
    for (const row of rs.recordset as Array<{ Username: string }>) {
      const username = String(row.Username || "").trim();
      if (!username) continue;
      const ins = pool.request();
      ins.input("username", sql.NVarChar, username);
      ins.input("family", sql.NVarChar, opts.family);
      ins.input("trId", sql.Int, trId);
      ins.input("fromStep", sql.NVarChar, stepId);
      ins.input("toStep", sql.NVarChar, actionName || stepId);
      ins.input("actor", sql.NVarChar, (opts.actor || "").slice(0, 100) || null);
      await ins.query(`
        INSERT INTO dbo.PanelNotification
          (Username, Family, TransactionId, FromStep, ToStep, Reason, Actor)
        VALUES
          (@username, @family, @trId, @fromStep, @toStep, N'acted', @actor)
      `);
    }
  } catch {
    /* notification must not block the wizard */
  }
}

export async function listStepNotifications(
  username: string,
  limit = 80,
): Promise<StepNotification[]> {
  const uid = username.trim();
  if (!uid) return [];
  await ensureStepNotificationSchema();
  const pool = await getAppPool();
  const sql = await getAppSql();
  const req = pool.request();
  req.input("username", sql.NVarChar, uid);
  req.input("limit", sql.Int, Math.min(200, Math.max(1, Math.floor(limit))));
  const rs = await req.query(`
    SELECT TOP (@limit)
      Id, Username, Family, TransactionId, FromStep, ToStep, Reason, Actor, At, ReadAt
    FROM dbo.PanelNotification WITH (NOLOCK)
    WHERE LOWER(Username) = LOWER(@username)
    ORDER BY At DESC, Id DESC
  `);
  return (rs.recordset as Array<Record<string, unknown>>).map((row) => {
    const family = asFamily(String(row.Family || ""));
    const reasonRaw = String(row.Reason || "");
    const reason =
      reasonRaw === "left" ? "left" : reasonRaw === "acted" ? "acted" : "arrived";
    const item = {
      id: Number(row.Id),
      username: String(row.Username || ""),
      family,
      transactionId: Number(row.TransactionId),
      fromStep: String(row.FromStep || ""),
      toStep: String(row.ToStep || ""),
      reason: reason as "arrived" | "left" | "acted",
      actor: row.Actor == null ? null : String(row.Actor),
      at: row.At instanceof Date ? row.At.toISOString() : String(row.At || ""),
      readAt:
        row.ReadAt == null
          ? null
          : row.ReadAt instanceof Date
            ? row.ReadAt.toISOString()
            : String(row.ReadAt),
    };
    return { ...item, title: titleFor(item) };
  });
}

export async function unreadStepNotificationCount(username: string): Promise<number> {
  const uid = username.trim();
  if (!uid) return 0;
  await ensureStepNotificationSchema();
  const pool = await getAppPool();
  const sql = await getAppSql();
  const req = pool.request();
  req.input("username", sql.NVarChar, uid);
  const rs = await req.query(`
    SELECT COUNT(1) AS n
    FROM dbo.PanelNotification WITH (NOLOCK)
    WHERE LOWER(Username) = LOWER(@username) AND ReadAt IS NULL
  `);
  return Number((rs.recordset[0] as { n?: number } | undefined)?.n || 0);
}

export async function markStepNotificationsRead(
  username: string,
  ids?: number[],
): Promise<void> {
  const uid = username.trim();
  if (!uid) return;
  await ensureStepNotificationSchema();
  const pool = await getAppPool();
  const sql = await getAppSql();
  const clean = (ids || [])
    .map((id) => Math.trunc(Number(id)))
    .filter((id) => Number.isFinite(id) && id > 0)
    .slice(0, 200);
  const req = pool.request();
  req.input("username", sql.NVarChar, uid);
  if (!clean.length) {
    await req.query(`
      UPDATE dbo.PanelNotification
      SET ReadAt = SYSUTCDATETIME()
      WHERE LOWER(Username) = LOWER(@username) AND ReadAt IS NULL
    `);
    return;
  }
  await req.query(`
    UPDATE dbo.PanelNotification
    SET ReadAt = SYSUTCDATETIME()
    WHERE LOWER(Username) = LOWER(@username)
      AND ReadAt IS NULL
      AND Id IN (${clean.join(",")})
  `);
}
