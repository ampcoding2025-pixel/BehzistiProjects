import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/http/authz";
import { withCors as applyCors, corsPreflight } from "@/lib/http/cors";
import { writeAudit } from "@/lib/audit/log";
import { invalidateKnowledgeCache } from "@/lib/knowledge";
import {
  approvePageCorrection,
  getUploadById,
} from "@/lib/knowledge-uploads";
import {
  getPdfPagePreview,
  ocrPdfPage,
  readStoredPdfBuffer,
} from "@/lib/ingest/pdf-pages";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function OPTIONS(req: Request) {
  return corsPreflight(req);
}

export async function GET(req: Request) {
  const withCors = (res: NextResponse) => applyCors(req, res);
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.error;

  const url = new URL(req.url);
  const id = url.searchParams.get("id") || "";
  const page = Number(url.searchParams.get("page") || "1");
  if (!id) {
    return withCors(NextResponse.json({ error: "id required" }, { status: 400 }));
  }

  const item = await getUploadById(id);
  if (!item) {
    return withCors(
      NextResponse.json({ error: "UPLOAD_NOT_FOUND" }, { status: 404 }),
    );
  }
  if (!item.storedFileName || !/\.pdf$/i.test(item.storedFileName)) {
    return withCors(
      NextResponse.json({ error: "NOT_A_PDF" }, { status: 400 }),
    );
  }

  try {
    const buffer = await readStoredPdfBuffer(item.storedFileName);
    const preview = await getPdfPagePreview({ buffer, page });
    const approved = item.pageCorrections?.[String(preview.page)] || null;
    return withCors(
      NextResponse.json({
        ok: true,
        id: item.id,
        page: preview.page,
        totalPages: preview.totalPages,
        imageDataUrl: preview.imageDataUrl,
        nativeText: preview.nativeText,
        approvedText: approved,
        hasCorrection: Boolean(approved),
      }),
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "PAGE_FAILED";
    return withCors(NextResponse.json({ error: message }, { status: 400 }));
  }
}

export async function POST(req: Request) {
  const withCors = (res: NextResponse) => applyCors(req, res);
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.error;

  const body = (await req.json()) as Record<string, unknown>;
  const action = String(body.action || "");
  const id = typeof body.id === "string" ? body.id : "";
  const page = Number(body.page || 1);
  if (!id) {
    return withCors(NextResponse.json({ error: "id required" }, { status: 400 }));
  }

  const item = await getUploadById(id);
  if (!item) {
    return withCors(
      NextResponse.json({ error: "UPLOAD_NOT_FOUND" }, { status: 404 }),
    );
  }
  if (!item.storedFileName || !/\.pdf$/i.test(item.storedFileName)) {
    return withCors(
      NextResponse.json({ error: "NOT_A_PDF" }, { status: 400 }),
    );
  }

  try {
    const buffer = await readStoredPdfBuffer(item.storedFileName);

    if (action === "ocr") {
      const result = await ocrPdfPage({ buffer, page });
      return withCors(
        NextResponse.json({
          ok: true,
          page: result.page,
          totalPages: result.totalPages,
          correctedText: result.correctedText,
          imageWidth: result.imageWidth,
          imageHeight: result.imageHeight,
          lines: result.lines,
        }),
      );
    }

    if (action === "approve_page") {
      const text = typeof body.text === "string" ? body.text : "";
      const updated = await approvePageCorrection(id, page, text, {
        by: auth.session?.user.displayName || auth.session?.user.email,
      });
      invalidateKnowledgeCache();
      await writeAudit({
        action: "knowledge.page_correction",
        actorId: auth.session?.user.id,
        actorName: auth.session?.user.displayName,
        resourceType: "knowledge_doc",
        resourceId: id,
        outcome: "ok",
        meta: { page },
      }).catch(() => undefined);
      return withCors(NextResponse.json({ ok: true, item: updated }));
    }

    return withCors(
      NextResponse.json({ error: "unknown_action" }, { status: 400 }),
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "PAGE_ACTION_FAILED";
    return withCors(NextResponse.json({ error: message }, { status: 400 }));
  }
}
