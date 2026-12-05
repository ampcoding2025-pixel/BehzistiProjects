/**
 * Run: npm run eval:providers
 * Compares lexical / ollama / openai-compatible on the Persian golden set.
 */
import path from "path";
import { fileURLToPath } from "url";
import { readFile, mkdir, writeFile } from "fs/promises";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

async function main() {
  const base = process.env.EVAL_BASE_URL || "http://127.0.0.1:3030";
  const golden = JSON.parse(
    await readFile(path.join(root, "data", "eval", "golden-set.json"), "utf8"),
  );

  const res = await fetch(`${base}/api/eval/providers`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ cases: golden.cases, persistChoice: false }),
  });
  const text = await res.text();
  if (!res.ok) {
    console.error("Provider eval failed:", res.status, text);
    process.exit(1);
  }
  const report = JSON.parse(text);
  await mkdir(path.join(root, "data", "eval", "reports"), { recursive: true });
  const out = path.join(
    root,
    "data",
    "eval",
    "reports",
    `providers-cli-${new Date().toISOString().replace(/[:.]/g, "-")}.json`,
  );
  await writeFile(out, JSON.stringify(report, null, 2), "utf8");

  console.log(`chosen=${report.chosen} winner=${report.winner}`);
  for (const c of report.comparisons) {
    if (!c.available) {
      console.log(`- ${c.provider}: unavailable (${c.error || "n/a"})`);
      continue;
    }
    console.log(
      `- ${c.provider}: passRate=${(c.passRate * 100).toFixed(1)}% ${c.passed}/${c.total} model=${c.model || "—"}`,
    );
  }
  console.log(`report → ${out}`);
  console.log(`chosen-provider → data/eval/chosen-provider.json`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
