/**
 * Revocation SLA drill: publish probe → revoke → confirm retrieve miss within TTL.
 * Run: node scripts/revocation-sla.mjs
 * Requires app on EVAL_BASE_URL with EVAL_OPEN/auth as configured.
 */
const base = process.env.EVAL_BASE_URL || "http://127.0.0.1:3030";
const ttlMs = Number(process.env.KNOWLEDGE_CACHE_TTL_MS || 60000);

async function main() {
  const create = await fetch(`${base}/api/knowledge/upload`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      action: "create",
      title: `SLA-PROBE-${Date.now()}`,
      text: "متن اختصاصی آزمایش لغو دسترسی سند برای سنجش SLA بازیابی",
      tags: ["sla-probe"],
      categoryIds: ["faq"],
    }),
  });
  const created = await create.json();
  if (!create.ok) {
    console.error("create failed (auth?):", create.status, created);
    process.exit(1);
  }
  const id = created.item.id;
  for (const status of ["in_review", "approved", "published"]) {
    const r = await fetch(`${base}/api/knowledge/upload`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "transition", id, status }),
    });
    if (!r.ok) {
      console.error("transition", status, await r.text());
      process.exit(1);
    }
  }

  const revokeAt = Date.now();
  await fetch(`${base}/api/knowledge/upload`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "transition", id, status: "revoked" }),
  });

  const deadline = revokeAt + Math.min(ttlMs, 5 * 60 * 1000) + 2000;
  let gone = false;
  while (Date.now() < deadline) {
    const evalRes = await fetch(`${base}/api/eval/rag`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "lexical",
        cases: [
          {
            id: "sla",
            question: "متن اختصاصی آزمایش لغو دسترسی سند برای سنجش SLA بازیابی",
            appId: "default",
            expect: { mustAbstain: true, minChunks: 0 },
          },
        ],
      }),
    });
    const report = await evalRes.json();
    const hit = report.results?.[0]?.chunkIds?.includes(id);
    if (!hit) {
      gone = true;
      break;
    }
    await new Promise((r) => setTimeout(r, 1000));
  }

  const elapsed = Date.now() - revokeAt;
  console.log(
    JSON.stringify(
      {
        docId: id,
        gone,
        elapsedMs: elapsed,
        ttlMs,
        pass: gone && elapsed <= 5 * 60 * 1000,
      },
      null,
      2,
    ),
  );
  process.exit(gone && elapsed <= 5 * 60 * 1000 ? 0 : 2);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
