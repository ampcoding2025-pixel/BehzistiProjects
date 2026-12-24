import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/http/authz";
import { loadUploadFaqItems } from "@/lib/upload-faq";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Build FAQ test questions from published uploaded PDFs / Excel / text. */
export async function GET(req: Request) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.error;

  const { searchParams } = new URL(req.url);
  const limit = Math.min(
    64,
    Math.max(4, Number(searchParams.get("limit") || 32) || 32),
  );
  const locale = (searchParams.get("locale") || "fa").trim() || "fa";

  const data = await loadUploadFaqItems(limit, locale);
  return NextResponse.json({
    uploadCount: data.uploadCount,
    pairCount: data.pairCount,
    count: data.items.length,
    uploads: data.uploads,
    faqs: data.items,
    locale: data.locale || locale,
    source: data.source,
  });
}
