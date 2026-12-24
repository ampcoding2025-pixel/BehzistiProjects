import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/http/authz";
import { withCors as applyCors, corsPreflight } from "@/lib/http/cors";
import { writeAudit } from "@/lib/audit/log";
import { invalidateKnowledgeCache } from "@/lib/knowledge";
import {
  buildOwnerRoleIndex,
  canTransition,
  createUpload,
  listUploads,
  listUploadsVisibleTo,
  seedFixtureUploads,
  updateUploadStatus,
  updateUploadText,
} from "@/lib/knowledge-uploads";
import type { KnowledgeLifecycleStatus, KnowledgeSource } from "@/lib/types";
import {
  buildOperatorContext,
  hasPermission,
} from "@/lib/operator-authz";
import { getRoutingStore } from "@/lib/routing";
import { extractKnowledgeFile } from "@/lib/ingest/extract";
import { isUserAclEnforced } from "@/lib/category-acl";
import { listSsoDirectoryUsers, ssoAclKey } from "@/lib/sso/directory";
import { withShareColumns } from "@/lib/knowledge-share-columns";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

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
  void import("@/lib/ingest/ocr-job")
    .then((m) => m.resumeQueuedOcrJobs())
    .catch(() => undefined);
  const routing = await getRoutingStore();
  const op = buildOperatorContext(auth, routing.agents);
  const user = auth.session?.user;
  const key = user ? ssoAclKey(user) : op.agent?.id || "";
  const viewerKeys = Array.from(
    new Set(
      [
        key,
        op.agent?.id || "",
        op.agent?.name || "",
        user?.id || "",
        user?.userName || "",
        user?.email || "",
        user?.displayName || "",
        user?.personalCode || "",
        user?.nationalCode || "",
      ]
        .map((v) => String(v || "").trim())
        .filter(Boolean),
    ),
  );

  const directory = await listSsoDirectoryUsers();
  const enrichCtx = {
    directory,
    agents: routing.agents,
    teams: routing.teams,
    departments: routing.departments,
  };

  const aclOn = user
    ? await isUserAclEnforced([
        user.userName,
        user.personalCode,
        user.nationalCode,
        user.email,
        user.id,
        key,
      ])
    : true;

  // فقط مدیر (و bypass) همه فایل‌ها را می‌بیند؛ بقیه بر اساس سلسله‌مراتب نقش.
  if (op.bypassed || op.agent?.role === "admin") {
    const items = withShareColumns(await listUploads(), enrichCtx);
    return withCors(
      NextResponse.json({
        items,
        viewerKey: key,
        viewerKeys,
        canSeeAll: true,
      }),
    );
  }

  // Category ACL flag kept for auditing; upload visibility uses role hierarchy.
  void aclOn;

  const teamIds = routing.teams
    .filter(
      (t) =>
        (t.memberIds || []).includes(key) ||
        (t.adminIds || []).includes(key) ||
        t.id === op.agent?.teamId,
    )
    .map((t) => t.id);
  const departmentIds = [
    op.agent?.departmentId,
    ...routing.teams
      .filter((t) => teamIds.includes(t.id))
      .flatMap((t) => [t.departmentId, ...(t.linkedDepartmentIds || [])]),
  ].filter(Boolean) as string[];
  const ownerRoleByKey = await buildOwnerRoleIndex({
    agents: routing.agents,
    directory,
  });
  const items = withShareColumns(
    await listUploadsVisibleTo({
      userKey: key,
      userKeys: viewerKeys,
      role: op.agent?.role,
      departmentIds,
      teamIds,
      departments: routing.departments,
      ownerRoleByKey,
    }),
    enrichCtx,
  );
  return withCors(
    NextResponse.json({
      items,
      viewerKey: key,
      viewerKeys,
      canSeeAll: false,
    }),
  );
}

async function createFromJson(
  req: Request,
  auth: Awaited<ReturnType<typeof requireAuth>> & { ok: true },
  body: Record<string, unknown>,
) {
  const withCors = (res: NextResponse) => applyCors(req, res);
  try {
    const item = await createUpload({
      source: body.source as KnowledgeSource | undefined,
      title: String(body.title || ""),
      text: String(body.text || ""),
      tags: Array.isArray(body.tags) ? (body.tags as string[]) : undefined,
      appIds: Array.isArray(body.appIds) ? (body.appIds as string[]) : undefined,
      categoryIds: Array.isArray(body.categoryIds)
        ? (body.categoryIds as string[])
        : undefined,
      documentNumber:
        typeof body.documentNumber === "string"
          ? body.documentNumber
          : undefined,
      issuer: typeof body.issuer === "string" ? body.issuer : undefined,
      effectiveFrom:
        typeof body.effectiveFrom === "string" ? body.effectiveFrom : undefined,
      effectiveTo:
        typeof body.effectiveTo === "string" ? body.effectiveTo : undefined,
      createdBy: auth.session?.user.displayName || auth.session?.user.email,
      ownerId: auth.session?.user
        ? ssoAclKey(auth.session.user)
        : undefined,
      status: "draft",
      extractionStatus: "manual",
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

async function createFromMultipart(
  req: Request,
  auth: Awaited<ReturnType<typeof requireAuth>> & { ok: true },
  form: FormData,
) {
  const withCors = (res: NextResponse) => applyCors(req, res);
  const file = form.get("file");
  if (!(file instanceof File)) {
    return withCors(
      NextResponse.json({ error: "file لازم است" }, { status: 400 }),
    );
  }
  const buf = Buffer.from(await file.arrayBuffer());
  // Defer heavy OCR to background worker so upload returns quickly.
  const extracted = await extractKnowledgeFile(
    {
      buffer: buf,
      originalName: file.name || "upload.bin",
      mimeType: file.type || undefined,
    },
    { deferOcr: true },
  );

  const title =
    String(form.get("title") || "").trim() ||
    (file.name || "سند").replace(/\.[^.]+$/, "");
  const categoryRaw = String(form.get("categoryIds") || form.get("categories") || "");
  const tagsRaw = String(form.get("tags") || "");
  const source = (String(form.get("source") || "circular") ||
    "circular") as KnowledgeSource;

  const isPdfUpload =
    extracted.mimeType === "application/pdf" ||
    /\.pdf$/i.test(extracted.originalName || "");
  const needsBackgroundOcr =
    Boolean(extracted.storedFileName) &&
    (isPdfUpload ||
      extracted.needsOcr === true ||
      extracted.status === "needs_ocr" ||
      extracted.brokenPersianNative === true);
  const pagesHint = Number(
    (extracted.pageHints || [])
      .find((h) => h.startsWith("total_pages:") || h.startsWith("pages:"))
      ?.split(":")[1] || 0,
  );

  // Allow needs_ocr drafts with empty text for later OCR / manual fill
  const text =
    extracted.text ||
    (extracted.status === "needs_ocr" ? "" : String(form.get("text") || ""));

  try {
    const item = await createUpload({
      source: ["faq", "circular", "law"].includes(source) ? source : "circular",
      title,
      text,
      tags: tagsRaw.split(/[,\s]+/).filter(Boolean),
      categoryIds: categoryRaw.split(/[,\s]+/).filter(Boolean),
      documentNumber: String(form.get("documentNumber") || "") || undefined,
      issuer: String(form.get("issuer") || "") || undefined,
      effectiveFrom: String(form.get("effectiveFrom") || "") || undefined,
      effectiveTo: String(form.get("effectiveTo") || "") || undefined,
      createdBy: auth.session?.user.displayName || auth.session?.user.email,
      ownerId: auth.session?.user
        ? ssoAclKey(auth.session.user)
        : undefined,
      status: "draft",
      extractionStatus: extracted.status,
      originalFileName: extracted.originalName,
      storedFileName: extracted.storedFileName,
      mimeType: extracted.mimeType,
      nativeText: extracted.nativeText,
      brokenPersianNative: extracted.brokenPersianNative,
      ocrJobStatus: needsBackgroundOcr
        ? "queued"
        : extracted.status === "ok" || extracted.status === "ocr_ok"
          ? "done"
          : "idle",
      ocrPagesTotal: pagesHint || undefined,
      ocrMismatchPercent:
        extracted.status === "ok" ? 0 : undefined,
    });

    invalidateKnowledgeCache();
    await writeAudit({
      action: "knowledge.upload.file",
      actorId: auth.session?.user.id,
      actorName: auth.session?.user.displayName,
      resourceType: "knowledge_doc",
      resourceId: item.id,
      outcome: extracted.status === "failed" ? "error" : "ok",
      meta: {
        extractionStatus: extracted.status,
        warning: extracted.warning ?? null,
        originalFileName: extracted.originalName,
        ocrQueued: needsBackgroundOcr,
      },
    }).catch(() => undefined);

    if (extracted.status === "failed" && !extracted.text) {
      return withCors(
        NextResponse.json(
          { error: extracted.warning || "extraction_failed", item },
          { status: 400 },
        ),
      );
    }

    if (needsBackgroundOcr && item.storedFileName) {
      const uploadId = item.id;
      void import("@/lib/ingest/ocr-job").then((m) =>
        m.scheduleUploadOcrJob(uploadId, { force: true }),
      );
      const { after } = await import("next/server");
      after(() => {
        void import("@/lib/ingest/ocr-job").then((m) =>
          m.scheduleUploadOcrJob(uploadId, { force: true }),
        );
      });
    }

    return withCors(
      NextResponse.json({
        ok: true,
        item,
        extraction: {
          status: extracted.status,
          warning: extracted.warning,
          ocrJobStatus: item.ocrJobStatus,
        },
      }),
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "UPLOAD_FAILED";
    return withCors(NextResponse.json({ error: message }, { status: 400 }));
  }
}

export async function POST(req: Request) {
  const withCors = (res: NextResponse) => applyCors(req, res);
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.error;

  const routing = await getRoutingStore();
  const op = buildOperatorContext(auth, routing.agents);
  if (!op.bypassed && !auth.session) {
    return withCors(
      NextResponse.json({ error: "احراز هویت لازم است" }, { status: 401 }),
    );
  }

  const contentType = req.headers.get("content-type") || "";

  if (contentType.includes("multipart/form-data")) {
    const form = await req.formData();
    const action = String(form.get("action") || "create");
    if (action !== "create") {
      return withCors(
        NextResponse.json(
          { error: "multipart فقط برای create پشتیبانی می‌شود" },
          { status: 400 },
        ),
      );
    }
    return createFromMultipart(req, auth, form);
  }

  const body = (await req.json()) as Record<string, unknown>;
  const action = String(body.action || "create");

  if (action === "create") {
    return createFromJson(req, auth, body);
  }

  if (action === "seed_fixtures") {
    try {
      const created = await seedFixtureUploads({
        createdBy: auth.session?.user.displayName || auth.session?.user.email,
      });
      invalidateKnowledgeCache();
      await writeAudit({
        action: "knowledge.seed_fixtures",
        actorId: auth.session?.user.id,
        actorName: auth.session?.user.displayName,
        resourceType: "knowledge_doc",
        resourceId: created.map((c) => c.id).join(",") || "none",
        outcome: "ok",
        meta: { count: created.length },
      }).catch(() => undefined);
      return withCors(
        NextResponse.json({
          ok: true,
          created,
          count: created.length,
        }),
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : "SEED_FAILED";
      return withCors(NextResponse.json({ error: message }, { status: 400 }));
    }
  }

  if (action === "update_text") {
    if (typeof body.id !== "string" || typeof body.text !== "string") {
      return withCors(
        NextResponse.json({ error: "id and text required" }, { status: 400 }),
      );
    }
    try {
      const item = await updateUploadText(body.id, body.text, {
        by: auth.session?.user.displayName || auth.session?.user.email,
      });
      invalidateKnowledgeCache();
      await writeAudit({
        action: "knowledge.edit_text",
        actorId: auth.session?.user.id,
        actorName: auth.session?.user.displayName,
        resourceType: "knowledge_doc",
        resourceId: item.id,
        outcome: "ok",
      }).catch(() => undefined);
      return withCors(NextResponse.json({ ok: true, item }));
    } catch (err) {
      const message = err instanceof Error ? err.message : "EDIT_FAILED";
      return withCors(NextResponse.json({ error: message }, { status: 400 }));
    }
  }

  if (action === "requeue_ocr") {
    const id = typeof body.id === "string" ? body.id : "";
    if (!id) {
      return withCors(
        NextResponse.json({ error: "id required" }, { status: 400 }),
      );
    }
    const current = (await listUploads()).find((x) => x.id === id);
    if (!current) {
      return withCors(
        NextResponse.json({ error: "UPLOAD_NOT_FOUND" }, { status: 404 }),
      );
    }
    if (!current.storedFileName) {
      return withCors(
        NextResponse.json({ error: "NO_STORED_FILE" }, { status: 400 }),
      );
    }
    const { patchUploadOcrFields } = await import("@/lib/knowledge-uploads");
    const item = await patchUploadOcrFields(id, {
      extractionStatus: "needs_ocr",
      ocrJobStatus: "queued",
      nativeText: current.nativeText || current.text || undefined,
      brokenPersianNative: true,
      text: "",
    });
    const { after } = await import("next/server");
    void import("@/lib/ingest/ocr-job").then((m) =>
      m.scheduleUploadOcrJob(id, { force: true }),
    );
    after(() => {
      void import("@/lib/ingest/ocr-job").then((m) =>
        m.scheduleUploadOcrJob(id, { force: true }),
      );
    });
    return withCors(NextResponse.json({ ok: true, item }));
  }

  if (action === "transition") {
    const id = typeof body.id === "string" ? body.id : "";
    const status = body.status as KnowledgeLifecycleStatus;
    if (!id || !status || !STATUSES.includes(status)) {
      return withCors(
        NextResponse.json(
          { error: "id and valid status required" },
          { status: 400 },
        ),
      );
    }

    const items = await listUploads();
    const current = items.find((x) => x.id === id);
    if (!current) {
      return withCors(
        NextResponse.json({ error: "UPLOAD_NOT_FOUND" }, { status: 404 }),
      );
    }

    const user = auth.session?.user;
    const ownerKey = (current.ownerId || "").trim().toLowerCase();
    const viewerKeys = new Set(
      [
        user ? ssoAclKey(user) : "",
        user?.id,
        user?.userName,
        user?.personalCode,
        user?.nationalCode,
        user?.email,
        op.agent?.id,
      ]
        .map((v) => String(v || "").trim().toLowerCase())
        .filter(Boolean),
    );
    const isOwner = Boolean(ownerKey && viewerKeys.has(ownerKey));

    if (status === "approved") {
      const allowed =
        op.bypassed ||
        isOwner ||
        hasPermission(op, "knowledgeApprove") ||
        hasPermission(op, "manageSettings") ||
        op.agent?.role === "admin" ||
        op.agent?.role === "supervisor";
      if (!allowed) {
        return withCors(
          NextResponse.json(
            {
              error:
                "مجوز تأیید ندارید — مالک فایل، سرپرست/مدیر یا permission دانش لازم است",
            },
            { status: 403 },
          ),
        );
      }
    }
    if (status === "published" || status === "deprecated" || status === "revoked") {
      const allowed =
        op.bypassed ||
        isOwner ||
        hasPermission(op, "knowledgePublish") ||
        hasPermission(op, "manageSettings") ||
        op.agent?.role === "admin" ||
        op.agent?.role === "supervisor";
      if (!allowed) {
        return withCors(
          NextResponse.json(
            {
              error:
                "مجوز انتشار/ابطال ندارید — مالک فایل، سرپرست/مدیر یا permission انتشار لازم است",
            },
            { status: 403 },
          ),
        );
      }
    }
    if (!canTransition(current.governance.status, status)) {
      return withCors(
        NextResponse.json(
          {
            error: `transition_not_allowed:${current.governance.status}->${status}`,
          },
          { status: 400 },
        ),
      );
    }

    try {
      const item = await updateUploadStatus(id, status, {
        note: typeof body.note === "string" ? body.note : undefined,
        by: auth.session?.user.displayName || auth.session?.user.email,
      });
      const { setLifecycleStatus } = await import("@/lib/knowledge-lifecycle");
      await setLifecycleStatus(item.id, status, {
        note: typeof body.note === "string" ? body.note : undefined,
      });
      invalidateKnowledgeCache();
      await writeAudit({
        action: "knowledge.transition",
        actorId: auth.session?.user.id,
        actorName: auth.session?.user.displayName,
        resourceType: "knowledge_doc",
        resourceId: item.id,
        outcome: "ok",
        meta: { status },
      }).catch(() => undefined);
      return withCors(NextResponse.json({ ok: true, item }));
    } catch (err) {
      const message = err instanceof Error ? err.message : "TRANSITION_FAILED";
      return withCors(NextResponse.json({ error: message }, { status: 400 }));
    }
  }

  return withCors(NextResponse.json({ error: "action نامعتبر" }, { status: 400 }));
}
