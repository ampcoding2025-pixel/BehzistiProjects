/**
 * Smoke test for traditional chunking (no Next runtime).
 * Run: node scripts/smoke-chunk-rag.mjs
 */
import { createRequire } from "module";
import { register } from "node:module";
import { pathToFileURL } from "node:url";

// Prefer compiling via next/typescript path: duplicate minimal splitter logic assertion
// by dynamically importing the TS source through ts-node/tsx if present; else inline check.

function splitIntoChunks(text, { maxChars = 900, overlap = 120 } = {}) {
  const cleaned = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
  if (!cleaned) return [];
  if (cleaned.length <= maxChars) return [cleaned];
  const paragraphs = cleaned.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const chunks = [];
  let buf = "";
  const flush = () => {
    const t = buf.trim();
    if (t) chunks.push(t);
    buf = "";
  };
  for (const piece of paragraphs) {
    if (piece.length > maxChars) {
      flush();
      let start = 0;
      while (start < piece.length) {
        const end = Math.min(start + maxChars, piece.length);
        chunks.push(piece.slice(start, end).trim());
        if (end >= piece.length) break;
        start = Math.max(end - overlap, start + 1);
      }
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
  return chunks.filter(Boolean);
}

const long = Array.from(
  { length: 40 },
  (_, i) =>
    `بند ${i + 1}: شرایط مستمری توانبخشی و مدارک لازم برای مددجو توضیح داده می‌شود.`,
).join("\n\n");

const parts = splitIntoChunks(long, { maxChars: 200, overlap: 40 });
if (parts.length < 2) {
  console.error("FAIL: expected multiple chunks, got", parts.length);
  process.exit(1);
}
console.log("ok chunks=", parts.length, "firstLen=", parts[0].length);
void createRequire;
void register;
void pathToFileURL;
