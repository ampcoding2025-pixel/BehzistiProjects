import { register } from "node:module";
import { pathToFileURL } from "node:url";

// Use tsx via spawn-less dynamic: write results by importing compiled path after build.
// For now call the API after noting files exist.
import { readFileSync, readdirSync, writeFileSync } from "fs";
import path from "path";

const faqDir = path.join(process.cwd(), "FAQ");
const files = readdirSync(faqDir).filter((f) => f.endsWith(".json"));
const didbanFiles = files.filter((f) => /didban/i.test(f));
const report = { files, didbanFiles, counts: {} };

for (const f of didbanFiles) {
  const raw = JSON.parse(readFileSync(path.join(faqDir, f), "utf8"));
  const n = Array.isArray(raw.faq) ? raw.faq.length : Array.isArray(raw) ? raw.length : 0;
  report.counts[f] = n;
  if (raw.faq?.[0]) {
    report.sample = {
      id: raw.faq[0].id,
      question: raw.faq[0].question,
      title: raw.title,
    };
  }
}

writeFileSync(
  path.join(process.cwd(), "scripts/check-didban-faq-out.json"),
  JSON.stringify(report, null, 2),
  "utf8",
);
console.log(JSON.stringify(report, null, 2));
