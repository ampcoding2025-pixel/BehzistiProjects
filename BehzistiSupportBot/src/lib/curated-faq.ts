/**
 * Curated FAQ corpus from project-root `FAQ/*.json`
 * Locale packs: `ICF_FAQ_FA.json` (fa) ↔ `ICF_FAQ.json` (en).
 * Default locale is Persian (`fa`).
 */
import { readdir, readFile } from "fs/promises";
import path from "path";
import type { KnowledgeLifecycleStatus } from "./types";
import type { IcfFaqItem } from "./icf-faq-core";

const FAQ_ROOT = path.join(process.cwd(), "FAQ");

export type FaqLocale = "fa" | "en";

export type CuratedFaqItem = {
  id: string;
  title: string;
  category?: string;
  tags?: string[];
  appIds?: string[];
  categoryIds?: string[];
  question: string;
  answer: string;
  status?: KnowledgeLifecycleStatus;
  version?: string;
  owner?: string;
  effectiveFrom?: string;
  effectiveTo?: string;
  meta?: Record<string, unknown>;
};

type WrapperFile = {
  title?: string;
  description?: string;
  language?: string;
  faq?: Array<{
    id?: string;
    category?: string;
    question?: string;
    answer?: string;
    source?: unknown;
  }>;
};

function normalizeLocale(raw?: string | null): FaqLocale {
  const v = (raw || "fa").trim().toLowerCase();
  return v === "en" || v === "english" ? "en" : "fa";
}

function languageFieldToLocale(language?: string): FaqLocale | "any" {
  if (!language) return "any";
  const v = language.trim().toLowerCase();
  if (v === "en" || v === "english" || v.startsWith("en")) return "en";
  if (
    v === "fa" ||
    v === "per" ||
    v === "persian" ||
    v === "farsi" ||
    v.includes("فارسی") ||
    v.includes("پارسی")
  ) {
    return "fa";
  }
  return "any";
}

/** `ICF_FAQ_FA.json` → stem `ICF_FAQ`, fileLocale `fa` */
function parseFaqFileName(file: string): {
  stem: string;
  fileLocale: FaqLocale | "any";
} {
  const base = file.replace(/\.json$/i, "");
  if (/_FA$/i.test(base) || /\.fa$/i.test(base)) {
    return {
      stem: base.replace(/(_FA|\.fa)$/i, ""),
      fileLocale: "fa",
    };
  }
  if (/_EN$/i.test(base) || /\.en$/i.test(base)) {
    return {
      stem: base.replace(/(_EN|\.en)$/i, ""),
      fileLocale: "en",
    };
  }
  return { stem: base, fileLocale: "any" };
}

function asFaqArray(
  raw: unknown,
  fileLocale: FaqLocale | "any",
): CuratedFaqItem[] {
  if (Array.isArray(raw)) {
    return raw
      .map((item, i) =>
        normalizeItem(item as Record<string, unknown>, i, null, fileLocale),
      )
      .filter((x): x is CuratedFaqItem => !!x);
  }
  if (raw && typeof raw === "object") {
    const wrap = raw as WrapperFile;
    const packTitle = wrap.title || null;
    const fromField = languageFieldToLocale(wrap.language);
    const resolvedLocale =
      fileLocale !== "any" ? fileLocale : fromField;
    const list = Array.isArray(wrap.faq) ? wrap.faq : [];
    return list
      .map((item, i) =>
        normalizeItem(
          item as Record<string, unknown>,
          i,
          packTitle,
          resolvedLocale,
        ),
      )
      .filter((x): x is CuratedFaqItem => !!x);
  }
  return [];
}

function normalizeItem(
  item: Record<string, unknown>,
  index: number,
  packTitle: string | null,
  packLocale: FaqLocale | "any",
): CuratedFaqItem | null {
  const question = String(item.question || "").trim();
  const answer = String(item.answer || "").trim();
  if (!question || !answer) return null;
  const id = String(item.id || `faq-${index + 1}`).trim();
  const category = String(item.category || "").trim() || undefined;
  const title =
    String(item.title || "").trim() || question.slice(0, 120) || id;
  const tags = Array.isArray(item.tags)
    ? item.tags.map(String)
    : category
      ? [category]
      : [];
  const idLower = id.toLowerCase();
  const packIsDidban =
    (packTitle && /دیده‌بان|didban|dideban/i.test(packTitle)) ||
    idLower.startsWith("didban-");
  const packIsIcf =
    (packTitle && /icf/i.test(packTitle)) || idLower.startsWith("icf-");
  const packIsArmaghan =
    (packTitle && /ارمغان|armaghan|mostamar/i.test(packTitle)) ||
    idLower.startsWith("armaghan-");
  const categoryIds = Array.isArray(item.categoryIds)
    ? item.categoryIds.map(String)
    : packIsDidban
      ? ["didban"]
      : packIsIcf
        ? ["icf"]
        : packIsArmaghan
          ? ["armaghan", "faq"]
          : category
            ? [category.toLowerCase().replace(/\s+/g, "-")]
            : ["general"];
  const appIds = Array.isArray(item.appIds)
    ? item.appIds.map(String)
    : ["*", "behzisti-portal"];

  return {
    id,
    title,
    category,
    tags,
    appIds,
    categoryIds,
    question,
    answer,
    status: (item.status as KnowledgeLifecycleStatus) || "published",
    version: String(item.version || "1"),
    owner: item.owner ? String(item.owner) : undefined,
    effectiveFrom: item.effectiveFrom
      ? String(item.effectiveFrom)
      : undefined,
    effectiveTo: item.effectiveTo ? String(item.effectiveTo) : undefined,
    meta: {
      packTitle: packTitle || "",
      source: item.source ?? null,
      locale: packLocale === "any" ? "fa" : packLocale,
      corpus: packIsDidban
        ? "didban"
        : packIsIcf
          ? "icf"
          : packIsArmaghan
            ? "armaghan"
            : "general",
    },
  };
}

type LoadedPack = {
  file: string;
  stem: string;
  fileLocale: FaqLocale | "any";
  contentLocale: FaqLocale | "any";
  items: CuratedFaqItem[];
};

async function readAllPacks(): Promise<LoadedPack[]> {
  let files: string[] = [];
  try {
    files = (await readdir(FAQ_ROOT)).filter((f) => f.endsWith(".json"));
  } catch {
    return [];
  }

  const packs = await Promise.all(
    files.map(async (f) => {
      const { stem, fileLocale } = parseFaqFileName(f);
      try {
        const raw = JSON.parse(
          await readFile(path.join(FAQ_ROOT, f), "utf8"),
        ) as unknown;
        const wrapLang =
          raw && typeof raw === "object" && !Array.isArray(raw)
            ? languageFieldToLocale((raw as WrapperFile).language)
            : "any";
        const contentLocale =
          fileLocale !== "any" ? fileLocale : wrapLang;
        const items = asFaqArray(raw, contentLocale);
        return {
          file: f,
          stem,
          fileLocale,
          contentLocale,
          items,
        } satisfies LoadedPack;
      } catch {
        return {
          file: f,
          stem,
          fileLocale,
          contentLocale: fileLocale,
          items: [],
        } satisfies LoadedPack;
      }
    }),
  );
  return packs.filter((p) => p.items.length > 0);
}

/**
 * Pick one pack per stem for the active locale.
 * Default locale: fa → prefers `*_FA.json` / language=فارسی.
 */
export function selectPacksForLocale(
  packs: LoadedPack[],
  locale: FaqLocale,
): LoadedPack[] {
  const byStem = new Map<string, LoadedPack[]>();
  for (const p of packs) {
    const list = byStem.get(p.stem) || [];
    list.push(p);
    byStem.set(p.stem, list);
  }

  const selected: LoadedPack[] = [];
  for (const [, group] of byStem) {
    const exact = group.find(
      (p) => p.fileLocale === locale || p.contentLocale === locale,
    );
    if (exact) {
      selected.push(exact);
      continue;
    }
    // Fall back: fa prefers unmarked Persian-looking packs; else first pack
    if (locale === "fa") {
      const anyFa = group.find((p) => p.contentLocale === "fa");
      selected.push(anyFa || group[0]);
    } else {
      const anyEn = group.find(
        (p) => p.contentLocale === "en" || p.fileLocale === "any",
      );
      selected.push(anyEn || group[0]);
    }
  }
  return selected;
}

/** Load curated FAQ packs for a UI/RAG locale (default: fa). */
export async function loadCuratedFaqItems(
  locale: FaqLocale | string = "fa",
): Promise<CuratedFaqItem[]> {
  const loc = normalizeLocale(locale);
  const packs = selectPacksForLocale(await readAllPacks(), loc);
  const seen = new Set<string>();
  const out: CuratedFaqItem[] = [];
  for (const pack of packs) {
    for (const item of pack.items) {
      // Namespace by locale so fa/en ids never collide in mixed caches
      const key = `${loc}:${item.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        ...item,
        meta: { ...item.meta, locale: loc, file: pack.file },
      });
    }
  }
  return out;
}

/** Playground / quality-check shape from curated FAQ (locale-aware). */
export async function loadCuratedFaqAsIcfItems(
  limit = 64,
  locale: FaqLocale | string = "fa",
): Promise<{
  source: "FAQ";
  locale: FaqLocale;
  packTitles: string[];
  files: string[];
  count: number;
  items: IcfFaqItem[];
}> {
  const loc = normalizeLocale(locale);
  const packs = selectPacksForLocale(await readAllPacks(), loc);
  const items = await loadCuratedFaqItems(loc);
  const packTitles = [
    ...new Set(
      items
        .map((i) => String(i.meta?.packTitle || "").trim())
        .filter(Boolean),
    ),
  ];
  // Prefer Didban workflow FAQs near the top so Playground shows them
  const ranked = [...items].sort((a, b) => {
    const score = (x: typeof a) => {
      const id = x.id.toLowerCase();
      if (id.startsWith("didban-wf-")) return 0;
      if (id.startsWith("didban-")) return 1;
      if (id.startsWith("icf-wf-")) return 2;
      if (id.startsWith("icf-")) return 3;
      return 4;
    };
    return score(a) - score(b);
  });
  const mapped: IcfFaqItem[] = ranked.slice(0, Math.max(4, limit)).map((f) => {
    const corpus = String(f.meta?.corpus || "");
    const pack = String(f.meta?.packTitle || "").trim();
    const uploadTitle =
      corpus === "didban" || f.id.toLowerCase().startsWith("didban-")
        ? pack || "دیده‌بان"
        : corpus === "icf" || f.id.toLowerCase().startsWith("icf-")
          ? pack || "ICF"
          : pack || "FAQ";
    return {
      id: f.id,
      code: f.categoryIds?.[0] || "faq",
      title: f.title,
      question: f.question,
      expectedAnswer: f.answer,
      kind: "code-to-title" as const,
      uploadId: corpus === "didban" ? "DIDBAN" : "FAQ",
      uploadTitle,
    };
  });
  return {
    source: "FAQ",
    locale: loc,
    packTitles,
    files: packs.map((p) => p.file),
    count: items.length,
    items: mapped,
  };
}
