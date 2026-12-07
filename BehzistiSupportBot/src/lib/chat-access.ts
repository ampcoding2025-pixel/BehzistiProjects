import { createHash, randomBytes, timingSafeEqual } from "crypto";
import { getOptionalAuth } from "@/lib/http/authz";
import {
  buildOperatorContext,
  hasPermission,
} from "@/lib/operator-authz";
import { getRoutingStore } from "@/lib/routing";
import type { ChatSession } from "@/lib/types";

export function mintChatAccessKey(): string {
  return randomBytes(24).toString("base64url");
}

export function readChatAccessKey(
  req: Request,
  body?: { accessKey?: string | null },
): string | null {
  const fromBody = body?.accessKey?.trim();
  if (fromBody) return fromBody;
  try {
    const q = new URL(req.url).searchParams.get("accessKey")?.trim();
    if (q) return q;
  } catch {
    /* ignore */
  }
  return req.headers.get("x-chat-access-key")?.trim() || null;
}

function keysEqual(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return ha.length === hb.length && timingSafeEqual(ha, hb);
}

/** Operator with queue visibility may load any session (console). */
export async function isChatOperator(req: Request): Promise<boolean> {
  const auth = await getOptionalAuth(req);
  if (!auth) return false;
  const routing = await getRoutingStore();
  const op = buildOperatorContext(
    { session: auth, bypassed: false },
    routing.agents,
  );
  return hasPermission(op, "viewQueue");
}

/**
 * Allow session read/continue when:
 * - caller is an authenticated operator with viewQueue, or
 * - request presents the session accessKey.
 */
export async function canAccessChatSession(
  req: Request,
  session: ChatSession,
  body?: { accessKey?: string | null },
): Promise<boolean> {
  if (await isChatOperator(req)) return true;
  const key = readChatAccessKey(req, body);
  if (!session.accessKey || !key) return false;
  return keysEqual(session.accessKey, key);
}

/** Never leak accessKey to operator console / list payloads. */
export function sessionForClient(
  session: ChatSession,
  opts?: { includeAccessKey?: boolean },
): ChatSession {
  if (opts?.includeAccessKey) return { ...session };
  const { accessKey: _drop, ...rest } = session;
  return rest;
}
