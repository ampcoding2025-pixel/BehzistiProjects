import { loadCuratedFaqAsIcfItems } from "@/lib/curated-faq";
import { listUploads, type UploadedKnowledgeItem } from "@/lib/knowledge-uploads";
import { extractFaqsFromUploadText, type UploadFaqItem } from "@/lib/upload-faq-core";
import { pinnedWorkflowFaqs } from "@/lib/workflows";

function isPublished(item: UploadedKnowledgeItem): boolean {
  return item.governance?.status === "published";
}

/** Prefer curated/OCR text; avoid broken BIDI native PDF layers for FAQ mining. */
function bodyForFaq(item: UploadedKnowledgeItem): string {
  const text = (item.text || "").trim();
  const native = (item.nativeText || "").trim();
  if (text.length >= 200) return text;
  if (item.brokenPersianNative) return text;
  if (native.length > Math.max(200, text.length * 2)) return native;
  return text || native;
}

export async function loadUploadFaqItems(
  limit = 32,
  locale: string = "fa",
): Promise<{
  uploadCount: number;
  pairCount: number;
  items: UploadFaqItem[];
  uploads: Array<{ id: string; title: string; faqCount: number; file?: string }>;
  source?: "FAQ" | "upload" | "mixed";
  locale?: string;
}> {
  const pinned = pinnedWorkflowFaqs(locale).map((it) => ({
    id: it.id,
    code: it.code,
    title: it.title,
    question: it.question,
    expectedAnswer: it.expectedAnswer,
    kind: it.kind,
    uploadId: it.uploadId,
    uploadTitle: it.uploadTitle,
    sourceFile: undefined as string | undefined,
  }));

  const curated = await loadCuratedFaqAsIcfItems(limit, locale);
  if (curated.items.length) {
    const items: UploadFaqItem[] = curated.items.map((it) => {
      const isDidban = it.id.toLowerCase().startsWith("didban-");
      const isIcf = it.id.toLowerCase().startsWith("icf-");
      const uploadTitle =
        (it as { uploadTitle?: string }).uploadTitle ||
        (isDidban
          ? "دیده‌بان"
          : isIcf
            ? "ICF"
            : curated.packTitles.join(" · ") || "FAQ");
      return {
        id: it.id,
        code: it.code,
        title: it.title || it.question.slice(0, 80),
        question: it.question,
        expectedAnswer: it.expectedAnswer,
        kind: it.kind,
        uploadId: isDidban ? "DIDBAN" : "FAQ",
        uploadTitle,
        sourceFile: curated.files.find((f) =>
          isDidban ? /didban/i.test(f) : isIcf ? /icf/i.test(f) : true,
        ),
      };
    });
    const merged = [
      ...pinned,
      ...items.filter((it) => !pinned.some((p) => p.id === it.id)),
    ].slice(0, limit);
    return {
      uploadCount: curated.files.length || 1,
      pairCount: curated.count,
      items: merged,
      uploads: [
        {
          id: "DIDBAN",
          title: "دیده‌بان — گردش‌کار و پیگیری",
          faqCount: items.filter((i) => i.id.toLowerCase().startsWith("didban-"))
            .length,
          file: curated.files.find((f) => /didban/i.test(f)),
        },
        {
          id: "FAQ",
          title: curated.packTitles.join(" · ") || "FAQ",
          faqCount: curated.count,
          file: curated.files[0],
        },
      ].filter((u) => u.faqCount > 0),
      source: "FAQ",
      locale: curated.locale,
    };
  }

  const uploads = (await listUploads()).filter(isPublished);
  const perUpload: Array<{
    id: string;
    title: string;
    faqCount: number;
    file?: string;
  }> = [];
  const all: UploadFaqItem[] = [];

  // Share budget across uploads so one huge ICF sheet doesn't hide PDF FAQs.
  const perCap = Math.max(4, Math.ceil(limit / Math.max(1, uploads.length)));

  for (const u of uploads) {
    const body = bodyForFaq(u);
    const faqs = extractFaqsFromUploadText(
      body,
      {
        uploadId: u.id,
        uploadTitle: u.title,
        sourceFile: u.originalFileName,
        title: u.title,
        source: u.source,
      },
      perCap,
    );
    perUpload.push({
      id: u.id,
      title: u.title,
      faqCount: faqs.length,
      file: u.originalFileName,
    });
    all.push(...faqs);
  }

  // Prefer ICF code FAQs + explicit Q/A, then others
  all.sort((a, b) => {
    const rank = (x: UploadFaqItem) =>
      x.code ? 0 : x.id.startsWith("qa-") ? 1 : x.id.startsWith("pass-") ? 2 : 3;
    return rank(a) - rank(b);
  });

  const merged = [
    ...pinned,
    ...all.filter((it) => !pinned.some((p) => p.id === it.id)),
  ].slice(0, limit);

  return {
    uploadCount: uploads.length,
    pairCount: all.filter((f) => Boolean(f.code)).length,
    items: merged,
    uploads: perUpload,
    source: pinned.length && all.length ? "mixed" : pinned.length ? "FAQ" : "upload",
    locale,
  };
}
