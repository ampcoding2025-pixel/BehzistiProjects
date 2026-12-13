/**
 * One-shot: run OCR for a queued upload by id.
 * Usage: node scripts/run-ocr-job.mjs upload-881b74a9
 */
import { createRequire } from "module";
import { pathToFileURL } from "url";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");
const uploadId = process.argv[2];
if (!uploadId) {
  console.error("Usage: node scripts/run-ocr-job.mjs <uploadId>");
  process.exit(1);
}

// Prefer tsx if available for path aliases
async function main() {
  try {
    const { register } = await import("node:module");
    // Fallback: spawn via npx tsx
  } catch {
    /* ignore */
  }
  const { spawnSync } = await import("child_process");
  const r = spawnSync(
    "npx",
    ["--yes", "tsx", "-e", `
import { runUploadOcrJob } from "./src/lib/ingest/ocr-job.ts";
const id = ${JSON.stringify(uploadId)};
console.log("OCR start", id);
await runUploadOcrJob(id);
const { getUploadById } = await import("./src/lib/knowledge-uploads.ts");
const item = await getUploadById(id);
console.log(JSON.stringify({
  id: item?.id,
  extractionStatus: item?.extractionStatus,
  ocrJobStatus: item?.ocrJobStatus,
  textLen: (item?.text || "").length,
  mismatch: item?.ocrMismatchPercent,
  pages: item?.ocrPagesDone + "/" + item?.ocrPagesTotal,
}, null, 2));
`],
    { cwd: root, stdio: "inherit", shell: true, env: process.env },
  );
  process.exit(r.status ?? 1);
}

main();
