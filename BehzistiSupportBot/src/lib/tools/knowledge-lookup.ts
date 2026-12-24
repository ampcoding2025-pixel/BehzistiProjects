import { retrieve } from "@/lib/rag";
import { toCitation } from "@/lib/knowledge-lifecycle";
import type { UploadVisibilityPrincipal } from "@/lib/knowledge-uploads";

export type KnowledgeLookupArgs = {
  query: string;
  appId?: string;
  categoryIds?: string[];
  topK?: number;
  uploadVisibility?: UploadVisibilityPrincipal | null;
  locale?: string;
};

export type KnowledgeLookupResult = {
  chunks: Array<{
    id: string;
    title: string;
    score: number;
    excerpt: string;
    status: string;
    validity?: string;
  }>;
  count: number;
};

export async function knowledgeLookup(
  args: KnowledgeLookupArgs,
): Promise<KnowledgeLookupResult> {
  const query = (args.query || "").trim();
  if (!query) throw new Error("INVALID_QUERY");
  if (query.length > 2000) throw new Error("QUERY_TOO_LONG");

  const topK = Math.min(12, Math.max(1, Number(args.topK) || 8));
  const chunks = await retrieve(query, {
    topK,
    appId: args.appId,
    categoryIds: args.categoryIds,
    answersOnly: true,
    uploadVisibility: args.uploadVisibility ?? null,
    locale: args.locale || "fa",
  });

  return {
    count: chunks.length,
    chunks: chunks.map((c) => {
      const cite = toCitation(c);
      return {
        id: cite.id,
        title: cite.title,
        score: cite.score,
        excerpt: cite.excerpt || "",
        status: cite.status,
        validity: cite.validity,
      };
    }),
  };
}
