import { getOllamaConfig } from "./ollama";

export type EmbeddingProvider = "local" | "ollama";

const DIM = 384;

function normalizeFa(text: string): string {
  return text
    .replace(/[ي]/g, "ی")
    .replace(/[ك]/g, "ک")
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[^\u0600-\u06FFa-zA-Z0-9\s]/g, " ")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function hashGram(gram: string): number {
  let h = 2166136261;
  for (let i = 0; i < gram.length; i++) {
    h ^= gram.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Persian-friendly hashed character n-gram embedding (offline, always available). */
export function localEmbed(text: string, dim = DIM): Float32Array {
  const n = normalizeFa(text);
  const vec = new Float32Array(dim);
  if (!n) return vec;
  for (let size = 2; size <= 3; size++) {
    for (let i = 0; i <= n.length - size; i++) {
      const gram = n.slice(i, i + size);
      if (gram.trim().length < size) continue;
      const idx = hashGram(gram) % dim;
      vec[idx] += size === 3 ? 1 : 0.6;
    }
  }
  // light token boosts
  for (const tok of n.split(" ").filter((t) => t.length > 2)) {
    vec[hashGram(`t:${tok}`) % dim] += 1.25;
  }
  return l2Normalize(vec);
}

function l2Normalize(vec: Float32Array): Float32Array {
  let sum = 0;
  for (let i = 0; i < vec.length; i++) sum += vec[i] * vec[i];
  const norm = Math.sqrt(sum) || 1;
  for (let i = 0; i < vec.length; i++) vec[i] /= norm;
  return vec;
}

export function cosine(a: Float32Array, b: Float32Array): number {
  const n = Math.min(a.length, b.length);
  let dot = 0;
  for (let i = 0; i < n; i++) dot += a[i] * b[i];
  return dot;
}

export function getEmbeddingProvider(): EmbeddingProvider {
  const raw = (process.env.EMBEDDING_PROVIDER || "local").trim().toLowerCase();
  return raw === "ollama" ? "ollama" : "local";
}

export async function embedText(
  text: string,
  provider = getEmbeddingProvider(),
): Promise<{ vector: Float32Array; provider: EmbeddingProvider }> {
  if (provider === "ollama") {
    const ollama = getOllamaConfig();
    const model = process.env.OLLAMA_EMBED_MODEL || ollama.model;
    try {
      const res = await fetch(`${ollama.baseUrl}/api/embeddings`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(Math.min(ollama.timeoutMs, 20000)),
        body: JSON.stringify({ model, prompt: text.slice(0, 8000) }),
      });
      if (res.ok) {
        const data = (await res.json()) as { embedding?: number[] };
        if (data.embedding?.length) {
          return {
            vector: l2Normalize(Float32Array.from(data.embedding)),
            provider: "ollama",
          };
        }
      }
    } catch {
      // fall through to local
    }
  }
  return { vector: localEmbed(text), provider: "local" };
}

type DocVec = { id: string; vector: Float32Array };

let docCacheKey = "";
let docCache: DocVec[] = [];

export function invalidateEmbeddingCache(): void {
  docCacheKey = "";
  docCache = [];
}

export async function embedDocuments(
  docs: Array<{ id: string; text: string }>,
  provider = getEmbeddingProvider(),
): Promise<DocVec[]> {
  const key = `${provider}:${docs.map((d) => d.id).join(",")}:${docs.length}`;
  if (key === docCacheKey && docCache.length === docs.length) return docCache;

  const out: DocVec[] = [];
  // Local embeds are sync-fast; ollama is sequential with local fallback per doc
  for (const d of docs) {
    const { vector } = await embedText(d.text, provider);
    out.push({ id: d.id, vector });
  }
  docCacheKey = key;
  docCache = out;
  return out;
}
