/**
 * Traditional RAG text splitter: paragraph → sentence → hard cut, with overlap.
 * Used before lexical/hybrid scoring so long uploads are not one retrieval unit.
 */

export type ChunkOptions = {
  /** Soft max characters per chunk (default 900). */
  maxChars?: number;
  /** Overlap into previous chunk (default 120). */
  overlap?: number;
};

function envInt(name: string, fallback: number): number {
  const raw = Number(process.env[name]);
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : fallback;
}

export function getChunkOptions(override?: ChunkOptions): Required<ChunkOptions> {
  return {
    maxChars: override?.maxChars ?? envInt("RAG_CHUNK_CHARS", 1600),
    overlap: override?.overlap ?? envInt("RAG_CHUNK_OVERLAP", 200),
  };
}

/** Whether uploads-only chunking is forced (static FAQ/circular kept whole unless huge). */
export function chunkUploadsOnly(): boolean {
  const raw = (process.env.RAG_CHUNK_UPLOADS_ONLY || "true").trim().toLowerCase();
  return raw !== "false" && raw !== "0";
}

function normalizeNewlines(text: string): string {
  return text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
}

function splitParagraphs(text: string): string[] {
  return text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
}

function splitSentences(text: string): string[] {
  const parts = text.split(/(?<=[.!?؟۔…])\s+|\n+/);
  return parts.map((p) => p.trim()).filter(Boolean);
}

function hardCut(text: string, maxChars: number, overlap: number): string[] {
  const out: string[] = [];
  let start = 0;
  while (start < text.length) {
    const end = Math.min(start + maxChars, text.length);
    out.push(text.slice(start, end).trim());
    if (end >= text.length) break;
    start = Math.max(end - overlap, start + 1);
  }
  return out.filter(Boolean);
}

/**
 * Pack pieces into chunks ≤ maxChars, carrying `overlap` chars into the next chunk.
 */
function packPieces(pieces: string[], maxChars: number, overlap: number): string[] {
  if (!pieces.length) return [];
  const chunks: string[] = [];
  let buf = "";

  const flush = () => {
    const t = buf.trim();
    if (t) chunks.push(t);
    buf = "";
  };

  for (const piece of pieces) {
    if (piece.length > maxChars) {
      flush();
      chunks.push(...hardCut(piece, maxChars, overlap));
      continue;
    }
    const candidate = buf ? `${buf}\n${piece}` : piece;
    if (candidate.length <= maxChars) {
      buf = candidate;
      continue;
    }
    flush();
    buf = piece;
  }
  flush();

  if (overlap <= 0 || chunks.length <= 1) return chunks;

  // Add trailing overlap from previous chunk for continuity (skip if already overlapping).
  const withOverlap: string[] = [chunks[0]];
  for (let i = 1; i < chunks.length; i++) {
    const prev = chunks[i - 1];
    const prefix = prev.slice(Math.max(0, prev.length - overlap)).trim();
    const next = chunks[i];
    if (prefix && !next.startsWith(prefix.slice(0, Math.min(40, prefix.length)))) {
      const merged = `${prefix}\n${next}`.trim();
      withOverlap.push(merged.length > maxChars + overlap ? next : merged);
    } else {
      withOverlap.push(next);
    }
  }
  return withOverlap;
}

/** Keep each PDF page together so table rows stay next to their titles. */
export function splitPdfPageChunks(
  text: string,
  opts?: ChunkOptions,
): string[] | null {
  const cleaned = normalizeNewlines(text);
  if (!/--- صفحه \d+ ---/.test(cleaned)) return null;
  const pages = cleaned
    .split(/(?=--- صفحه \d+ ---)/)
    .map((page) => page.trim())
    .filter(Boolean);
  if (pages.length < 2) return null;
  const { maxChars } = getChunkOptions(opts);
  const out: string[] = [];
  for (const page of pages) {
    if (page.length <= Math.floor(maxChars * 1.5)) out.push(page);
    else out.push(...splitIntoChunks(page, opts));
  }
  return out;
}

/** Split document body into overlapping retrieval chunks. */
export function splitIntoChunks(text: string, opts?: ChunkOptions): string[] {
  const { maxChars, overlap } = getChunkOptions(opts);
  const cleaned = normalizeNewlines(text);
  if (!cleaned) return [];
  if (cleaned.length <= maxChars) return [cleaned];

  const paragraphs = splitParagraphs(cleaned);
  const packedFromParagraphs = packPieces(paragraphs, maxChars, overlap);
  if (packedFromParagraphs.every((c) => c.length <= maxChars * 1.15)) {
    return packedFromParagraphs;
  }

  const sentences = splitSentences(cleaned);
  return packPieces(sentences, maxChars, overlap);
}
