/**
 * Run: npm run eval:rag
 * Evaluates lexical retrieve + buildAnswer + wantsHuman against data/eval/golden-set.json
 */
import { createRequire } from "module";
import path from "path";
import { fileURLToPath } from "url";
import { readFile, writeFile, mkdir } from "fs/promises";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);

// Compile-free path: invoke via next-built isn't available; use dynamic ts via tsx if present,
// otherwise spawn node with a tiny HTTP call to local eval API.
async function main() {
  const base = process.env.EVAL_BASE_URL || "http://127.0.0.1:3030";
  const golden = JSON.parse(
    await readFile(path.join(root, "data", "eval", "golden-set.json"), "utf8"),
  );

  const res = await fetch(`${base}/api/eval/rag`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ cases: golden.cases }),
  });
  const text = await res.text();
  if (!res.ok) {
    console.error("Eval API failed:", res.status, text);
    process.exit(1);
  }
  const report = JSON.parse(text);
  await mkdir(path.join(root, "data", "eval", "reports"), { recursive: true });
  const out = path.join(
    root,
    "data",
    "eval",
    "reports",
    `rag-${new Date().toISOString().replace(/[:.]/g, "-")}.json`,
  );
  await writeFile(out, JSON.stringify(report, null, 2), "utf8");
  console.log(`passRate=${(report.passRate * 100).toFixed(1)}% passed=${report.passed}/${report.total}`);
  console.log(`report → ${out}`);
  if (report.passRate < (Number(process.env.EVAL_MIN_PASS_RATE) || 0.75)) {
    process.exit(2);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
