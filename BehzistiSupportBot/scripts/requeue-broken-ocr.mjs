import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const p = path.join(__dirname, "../data/runtime/knowledge-uploads.json");
const store = JSON.parse(fs.readFileSync(p, "utf8"));
const ARABIC_PRESENTATION = /[\uFB50-\uFDFF\uFE70-\uFEFF]/g;

function isBroken(text) {
  const cleaned = String(text || "").replace(/\u0000/g, "").trim();
  const presentation = (cleaned.match(ARABIC_PRESENTATION) || []).length;
  const persian = (cleaned.match(/[\u0600-\u06FF]/g) || []).length;
  return (
    presentation >= 40 ||
    (presentation >= 12 && presentation >= Math.max(24, persian * 0.35))
  );
}

let n = 0;
for (const item of store.items) {
  if (item.extractionStatus !== "ok") continue;
  if (!item.storedFileName) continue;
  if (!isBroken(item.text || "")) continue;
  item.nativeText = item.nativeText || item.text;
  item.brokenPersianNative = true;
  item.extractionStatus = "needs_ocr";
  item.ocrJobStatus = "queued";
  item.text = "";
  n += 1;
  console.log("requeued", item.id, item.originalFileName || item.title);
}
fs.writeFileSync(p, JSON.stringify(store, null, 2));
console.log("total", n);
