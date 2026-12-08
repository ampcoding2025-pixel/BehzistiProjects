import { loadCuratedFaqAsIcfItems } from "@/lib/curated-faq";
import { listUploads } from "@/lib/knowledge-uploads";
import {
  buildIcfFaqFromPairs,
  parseIcfCodePairs,
  type IcfFaqItem,
} from "@/lib/icf-faq-core";

export type { AnswerGap, IcfFaqItem } from "@/lib/icf-faq-core";
export {
  assessAnswerGap,
  buildIcfFaqFromPairs,
  parseIcfCodePairs,
} from "@/lib/icf-faq-core";

/**
 * Prefer curated `FAQ/ICF_FAQ_FA.json` (fa default) or `FAQ/ICF_FAQ.json` (en).
 * Fall back to mining ICF code pairs from published uploads.
 */
export async function loadIcfFaqItems(
  limit = 24,
  locale: string = "fa",
): Promise<{
  uploadId: string | null;
  uploadTitle: string | null;
  items: IcfFaqItem[];
  pairCount: number;
  source: "FAQ" | "upload";
}> {
  const curated = await loadCuratedFaqAsIcfItems(limit, locale);
  if (curated.items.length) {
    return {
      uploadId: "FAQ",
      uploadTitle:
        curated.packTitles.join(" · ") || "FAQ (project folder)",
      items: curated.items,
      pairCount: curated.count,
      source: "FAQ",
    };
  }

  const uploads = await listUploads();
  const icf =
    uploads.find(
      (u) =>
        (u.categoryIds || []).includes("icf") ||
        /icf/i.test(u.title) ||
        /icf/i.test(u.governance?.documentNumber || "") ||
        /icf/i.test(u.originalFileName || ""),
    ) || null;

  if (!icf?.text?.trim()) {
    return {
      uploadId: null,
      uploadTitle: null,
      items: [],
      pairCount: 0,
      source: "upload",
    };
  }

  const pairs = parseIcfCodePairs(icf.text);
  const items = buildIcfFaqFromPairs(pairs, icf.id, limit);
  return {
    uploadId: icf.id,
    uploadTitle: icf.title,
    items,
    pairCount: pairs.length,
    source: "upload",
  };
}
