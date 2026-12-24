import { NextResponse } from "next/server";
import {
  listLifecycleOverrides,
  setLifecycleStatus,
} from "@/lib/knowledge-lifecycle";
import type { KnowledgeLifecycleStatus } from "@/lib/types";
import { requireAuth } from "@/lib/http/authz";
import { withCors as applyCors } from "@/lib/http/cors";
import { writeAudit } from "@/lib/audit/log";
import { invalidateKnowledgeCache } from "@/lib/knowledge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const STATUSES: KnowledgeLifecycleStatus[] = [
  "draft",
  "in_review",
  "approved",
  "published",
  "deprecated",
  "revoked",
];

export async function GET(req: Request) {
  const withCors = (res: NextResponse) => applyCors(req, res);
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.error;
  const overrides = await listLifecycleOverrides();
  return withCors(NextResponse.json({ overrides }));
}

/** Publish / revoke / deprecate a knowledge doc (runtime override; ≤ cache TTL propagation). */
export async function POST(req: Request) {
  const withCors = (res: NextResponse) => applyCors(req, res);
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.error;

  const body = (await req.json()) as {
    docId?: string;
    status?: KnowledgeLifecycleStatus;
    version?: string;
    note?: string;
  };

  if (!body.docId?.trim() || !body.status || !STATUSES.includes(body.status)) {
    return withCors(
      NextResponse.json({ error: "docId and valid status are required" }, { status: 400 }),
    );
  }

  const override = await setLifecycleStatus(body.docId.trim(), body.status, {
    version: body.version,
    note: body.note,
  });
  invalidateKnowledgeCache();

  await writeAudit({
    action: "knowledge.lifecycle",
    actorId: auth.session?.user.id,
    actorName: auth.session?.user.displayName,
    resourceType: "knowledge_doc",
    resourceId: body.docId.trim(),
    outcome: "ok",
    meta: { status: body.status },
  }).catch(() => undefined);

  return withCors(
    NextResponse.json({
      ok: true,
      override,
      note: "Retrieval uses published docs only. Cache TTL defaults to 60s (KNOWLEDGE_CACHE_TTL_MS).",
    }),
  );
}
