import type { AuditEvent } from "@/lib/audit/log";
import { dbQuery } from "./client";

export async function pgWriteAudit(event: AuditEvent): Promise<void> {
  await dbQuery(
    `INSERT INTO audit_events
      (id, at, action, actor_id, actor_name, resource_type, resource_id, app_id, outcome, detail, meta)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb)
     ON CONFLICT (id) DO NOTHING`,
    [
      event.id,
      event.at,
      event.action,
      event.actorId ?? null,
      event.actorName ?? null,
      event.resourceType ?? null,
      event.resourceId ?? null,
      event.appId ?? null,
      event.outcome,
      event.detail ?? null,
      event.meta ? JSON.stringify(event.meta) : null,
    ],
  );
}

export async function pgListAuditEvents(limit = 100): Promise<AuditEvent[]> {
  const take = Math.max(1, Math.min(limit, 500));
  const res = await dbQuery<{
    id: string;
    at: Date;
    action: string;
    actor_id: string | null;
    actor_name: string | null;
    resource_type: string | null;
    resource_id: string | null;
    app_id: string | null;
    outcome: AuditEvent["outcome"];
    detail: string | null;
    meta: AuditEvent["meta"] | null;
  }>(
    `SELECT id, at, action, actor_id, actor_name, resource_type, resource_id, app_id, outcome, detail, meta
     FROM audit_events
     ORDER BY at DESC
     LIMIT $1`,
    [take],
  );

  return res.rows.map((r) => ({
    id: r.id,
    at: r.at.toISOString(),
    action: r.action,
    actorId: r.actor_id ?? undefined,
    actorName: r.actor_name ?? undefined,
    resourceType: r.resource_type ?? undefined,
    resourceId: r.resource_id ?? undefined,
    appId: r.app_id ?? undefined,
    outcome: r.outcome,
    detail: r.detail ?? undefined,
    meta: r.meta ?? undefined,
  }));
}
