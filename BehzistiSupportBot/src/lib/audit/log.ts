import { appendFile, mkdir, readFile } from "fs/promises";
import path from "path";
import { randomUUID } from "crypto";
import { runtimeDir } from "@/lib/persist/atomic";
import { redactPii } from "@/lib/privacy/pii";
import { getStorageBackend } from "@/lib/db/client";

export type AuditEvent = {
  id: string;
  at: string;
  action: string;
  actorId?: string;
  actorName?: string;
  resourceType?: string;
  resourceId?: string;
  appId?: string;
  outcome: "ok" | "error" | "denied";
  detail?: string;
  meta?: Record<string, string | number | boolean | null>;
};

const AUDIT_FILE = path.join(runtimeDir(), "audit.jsonl");
const MAX_READ = 500;

export async function writeAudit(
  event: Omit<AuditEvent, "id" | "at"> & { at?: string },
): Promise<void> {
  await mkdir(runtimeDir(), { recursive: true });
  const detail = event.detail ? redactPii(event.detail, { maxLen: 400 }).text : undefined;
  const row: AuditEvent = {
    id: randomUUID(),
    at: event.at || new Date().toISOString(),
    action: event.action,
    actorId: event.actorId,
    actorName: event.actorName,
    resourceType: event.resourceType,
    resourceId: event.resourceId,
    appId: event.appId,
    outcome: event.outcome,
    detail,
    meta: event.meta,
  };

  // Always keep local JSONL for SIEM shipping / offline evidence
  await appendFile(AUDIT_FILE, `${JSON.stringify(row)}\n`, "utf8");

  if (getStorageBackend() === "postgres") {
    try {
      const { pgWriteAudit } = await import("@/lib/db/audit-pg");
      await pgWriteAudit(row);
    } catch (err) {
      console.error("[audit] postgres write failed", err);
    }
  }
}

export async function listAuditEvents(limit = 100): Promise<AuditEvent[]> {
  if (getStorageBackend() === "postgres") {
    try {
      const { pgListAuditEvents } = await import("@/lib/db/audit-pg");
      return await pgListAuditEvents(limit);
    } catch (err) {
      console.error("[audit] postgres read failed; falling back to jsonl", err);
    }
  }

  try {
    const raw = await readFile(AUDIT_FILE, "utf8");
    const lines = raw.split("\n").filter(Boolean);
    const take = Math.max(1, Math.min(limit, MAX_READ));
    const slice = lines.slice(-take);
    const events: AuditEvent[] = [];
    for (const line of slice.reverse()) {
      try {
        events.push(JSON.parse(line) as AuditEvent);
      } catch {
        /* skip bad line */
      }
    }
    return events;
  } catch {
    return [];
  }
}

export function auditFilePath(): string {
  return AUDIT_FILE;
}
