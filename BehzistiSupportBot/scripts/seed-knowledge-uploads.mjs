/**
 * Seed governance upload queue from data/knowledge fixtures + sample JSON.
 * Tests file extract → draft path without SSO (writes runtime store directly).
 *
 *   node scripts/seed-knowledge-uploads.mjs
 */
import { createHash, randomBytes, randomUUID } from "crypto";
import { mkdir, readFile, writeFile, copyFile } from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const runtime = path.join(root, "data", "runtime");
const fixturesDir = path.join(root, "data", "knowledge", "fixtures");
const filesDir = path.join(runtime, "knowledge-files");
const storeFile = path.join(runtime, "knowledge-uploads.json");

async function loadStore() {
  try {
    const raw = await readFile(storeFile, "utf8");
    const parsed = JSON.parse(raw);
    return { items: Array.isArray(parsed.items) ? parsed.items : [] };
  } catch {
    return { items: [] };
  }
}

async function saveStore(store) {
  await mkdir(runtime, { recursive: true });
  const tmp = `${storeFile}.${randomBytes(4).toString("hex")}.tmp`;
  await writeFile(tmp, JSON.stringify(store, null, 2), "utf8");
  const { rename } = await import("fs/promises");
  await rename(tmp, storeFile);
}

function makeItem({
  title,
  text,
  source,
  categoryIds,
  tags,
  documentNumber,
  issuer,
  originalFileName,
  storedFileName,
}) {
  const now = new Date().toISOString();
  return {
    id: `upload-${randomUUID().slice(0, 8)}`,
    source,
    title,
    text,
    tags: tags || [],
    appIds: ["*"],
    categoryIds,
    governance: {
      status: "draft",
      version: "1",
      documentNumber,
      issuer,
      categoryIds,
      owner: "seed-script",
      validity: "authoritative",
    },
    createdAt: now,
    updatedAt: now,
    createdBy: "seed-script",
    extractionStatus: "ok",
    originalFileName,
    storedFileName,
    mimeType: "text/plain",
    versionHistory: [],
  };
}

async function seedFromFixture(fileName, meta) {
  const src = path.join(fixturesDir, fileName);
  const text = (await readFile(src, "utf8")).trim();
  await mkdir(filesDir, { recursive: true });
  const stored = `${Date.now()}-${createHash("sha1").update(fileName).digest("hex").slice(0, 8)}.txt`;
  await copyFile(src, path.join(filesDir, stored));
  return makeItem({
    ...meta,
    text,
    originalFileName: fileName,
    storedFileName: stored,
  });
}

async function extractSpreadsheetText(buf) {
  const XLSX = await import("xlsx");
  const wb = XLSX.read(buf, { type: "buffer", cellDates: true });
  const parts = [];
  for (const name of wb.SheetNames) {
    const sheet = wb.Sheets[name];
    if (!sheet) continue;
    const rows = XLSX.utils.sheet_to_json(sheet, {
      header: 1,
      defval: "",
      raw: false,
    });
    const lines = [];
    for (const row of rows) {
      if (!Array.isArray(row)) continue;
      const cells = row
        .map((c) => String(c ?? "").replace(/\s+/g, " ").trim())
        .filter((c) => c.length > 0);
      if (!cells.length) continue;
      lines.push(cells.length === 2 ? `${cells[0]} — ${cells[1]}` : cells.join("\t"));
    }
    if (!lines.length) continue;
    if (wb.SheetNames.length > 1) parts.push(`## ${name}`);
    parts.push(lines.join("\n"));
  }
  return parts.join("\n\n").trim();
}

async function seedFromExcel(relPath, meta) {
  const src = path.join(root, relPath);
  const buf = await readFile(src);
  const text = await extractSpreadsheetText(buf);
  await mkdir(filesDir, { recursive: true });
  const originalFileName = path.basename(src);
  const stored = `${Date.now()}-${createHash("sha1").update(originalFileName).digest("hex").slice(0, 8)}.xlsx`;
  await copyFile(src, path.join(filesDir, stored));
  return {
    ...makeItem({
      ...meta,
      text,
      originalFileName,
      storedFileName: stored,
    }),
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  };
}

async function main() {
  const store = await loadStore();
  const before = store.items.length;

  const seeded = [
    await seedFromFixture("circ-1403-12-sla.txt", {
      title: "بخشنامه به‌روزرسانی فرآیند پاسخگویی به درخواست‌های خدمت",
      source: "circular",
      categoryIds: ["circular", "operations", "sla"],
      tags: ["پاسخگویی", "خدمت", "SLA"],
      documentNumber: "۱۴۰۳/۱۲",
      issuer: "سازمان بهزیستی کشور",
    }),
    await seedFromFixture("circ-1402-88-privacy.txt", {
      title: "بخشنامه محرمانگی اطلاعات مددجویان",
      source: "circular",
      categoryIds: ["circular", "privacy"],
      tags: ["محرمانگی", "حریم خصوصی"],
      documentNumber: "۱۴۰۲/۸۸",
      issuer: "سازمان بهزیستی کشور",
    }),
    await seedFromFixture("faq-001-register.txt", {
      title: "نحوه ثبت‌نام در سامانه خدمات بهزیستی",
      source: "faq",
      categoryIds: ["faq", "systems"],
      tags: ["ثبت‌نام", "سامانه"],
      documentNumber: "faq-001",
      issuer: "سازمان بهزیستی کشور",
    }),
    await seedFromExcel(path.join("knowledge", "کدهایICF.xlsx"), {
      title: "کدهای ICF (طبقه‌بندی بین‌المللی کارکرد، معلولیت و سلامت)",
      source: "law",
      categoryIds: ["law", "icf", "disability"],
      tags: ["ICF", "کد", "معلولیت"],
      documentNumber: "ICF-codes",
      issuer: "سازمان بهزیستی کشور",
    }),
  ];

  // Avoid dupes by title if re-run
  const existingTitles = new Set(store.items.map((i) => i.title));
  const added = [];
  for (const item of seeded) {
    if (existingTitles.has(item.title)) continue;
    store.items.unshift(item);
    added.push(item);
  }
  await saveStore(store);

  console.log(
    JSON.stringify(
      {
        ok: true,
        before,
        added: added.map((i) => ({ id: i.id, title: i.title, file: i.originalFileName })),
        total: store.items.length,
      },
      null,
      2,
    ),
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
