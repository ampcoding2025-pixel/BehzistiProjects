import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/http/authz";
import { withCors as applyCors, corsPreflight } from "@/lib/http/cors";
import { writeAudit } from "@/lib/audit/log";
import { invalidateKnowledgeCache } from "@/lib/knowledge";
import {
  canTransition,
  createUpload,
  listUploads,
  updateUploadStatus,
} from "@/lib/knowledge-uploads";
import type { KnowledgeLifecycleStatus, KnowledgeSource } from "@/lib/types";
import {
  buildOperatorContext,
  hasPermission,
} from "@/lib/operator-authz";
import { getRoutingStore } from "@/lib/routing";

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

export async function OPTIONS(req: Request) {
  return corsPreflight(req);
}

export async function GET(req: Request) {
  const withCors = (res: NextResponse) => applyCors(req, res);
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.error;
  const items = await listUploads();
  return withCors(NextResponse.json({ items }));
}

export async function POST(req: Request) {
  const withCors = (res: NextResponse) => applyCors(req, res);
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.error;

  const routing = await getRoutingStore();
  const op = buildOperatorContext(auth, routing.agents);
  // Allow bypassed local + any authenticated user to draft; publish needs manageSettings-ish
  if (!op.bypassed && !auth.session) {
    return withCors(NextResponse.json({ error: "احراز هویت لازم است" }, { status: 401 }));
  }

  const body = (await req.json()) as {
    action?: "create" | "transition";
    source?: KnowledgeSource;
    title?: string;
    text?: string;
    tags?: string[];
    appIds?: string[];
    categoryIds?: string[];
    documentNumber?: string;
    issuer?: string;
    id?: string;
    status?: KnowledgeLifecycleStatus;
    note?: string;
  };

  const action = body.action || "create";

  if (action === "create") {
    try {
      const item = await createUpload({
        source: body.source,
        title: body.title || "",
        text: body.text || "",
        tags: body.tags,
        appIds: body.appIds,
        categoryIds: body.categoryIds,
        documentNumber: body.documentNumber,
        issuer: body.issuer,
        createdBy: auth.session?.user.displayName || auth.session?.user.email,
        status: "draft",
      });
      invalidateKnowledgeCache();
      await writeAudit({
        action: "knowledge.upload",
        actorId: auth.session?.user.id,
        actorName: auth.session?.user.displayName,
        resourceType: "knowledge_doc",
        resourceId: item.id,
        outcome: "ok",
      }).catch(() => undefined);
      return withCors(NextResponse.json({ ok: true, item }));
    } catch (err) {
      const message = err instanceof Error ? err.message : "UPLOAD_FAILED";
      return withCors(NextResponse.json({ error: message }, { status: 400 }));
    }
  }

  if (action === "transition") {
    if (!body.id || !body.status || !STATUSES.includes(body.status)) {
      return withCors(
        NextResponse.json({ error: "id and valid status required" }, { status: 400 }),
      );
    }
    if (
      (body.status === "published" || body.status === "approved") &&
      !op.bypassed &&
      !hasPermission(op, "manageSettings") &&
      op.agent?.role !== "admin" &&
      op.agent?.role !== "supervisor"
    ) {
      return withCors(
        NextResponse.json(
          { error: "فقط سرپرست/مدیر می‌تواند تأیید یا انتشار کند" },
          { status: 403 },
        ),
      );
    }

    const items = await listUploads();
    const current = items.find((x) => x.id === body.id);
    if (!current) {
      return withCors(NextResponse.json({ error: "UPLOAD_NOT_FOUND" }, { status: 404 }));
    }
    if (!canTransition(current.governance.status, body.status)) {
      return withCors(
        NextResponse.json(
          {
            error: `transition_not_allowed:${current.governance.status}->${body.status}`,
          },
          { status: 400 },
        ),
      );
    }

    const item = await updateUploadStatus(body.id, body.status, { note: body.note });
    // Keep lifecycle override file in sync for published/revoked visibility
    const { setLifecycleStatus } = await import("@/lib/knowledge-lifecycle");
    await setLifecycleStatus(item.id, body.status, { note: body.note });
    invalidateKnowledgeCache();
    await writeAudit({
      action: "knowledge.transition",
      actorId: auth.session?.user.id,
      actorName: auth.session?.user.displayName,
      resourceType: "knowledge_doc",
      resourceId: item.id,
      outcome: "ok",
      meta: { status: body.status },
    }).catch(() => undefined);
    return withCors(NextResponse.json({ ok: true, item }));
  }

  return withCors(NextResponse.json({ error: "action نامعتبر" }, { status: 400 }));
}
