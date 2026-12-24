/**
 * P0-04 / P0-05 negative tests: unauthenticated access + CORS reject.
 * Run: npm run test:authz  (app must be running; AUTH_REQUIRED=true)
 */
const base = process.env.EVAL_BASE_URL || "http://127.0.0.1:3030";

const PROTECTED = [
  { method: "GET", path: "/api/handoff" },
  { method: "GET", path: "/api/routing" },
  { method: "GET", path: "/api/knowledge" },
  { method: "GET", path: "/api/knowledge/lifecycle" },
  { method: "GET", path: "/api/knowledge/acl" },
  { method: "GET", path: "/api/audit" },
  { method: "GET", path: "/api/agent-trace" },
  { method: "GET", path: "/api/tools" },
  { method: "GET", path: "/api/stats" },
  { method: "GET", path: "/api/feedback" },
  { method: "GET", path: "/api/ai/providers" },
  { method: "GET", path: "/api/ollama" },
  { method: "GET", path: "/api/database-connections" },
  {
    method: "GET",
    path: "/api/chat?sessionId=00000000-0000-0000-0000-000000000001",
    expectStatuses: [403, 404],
  },
  {
    method: "POST",
    path: "/api/handoff",
    body: { action: "claim", sessionId: "00000000-0000-0000-0000-000000000000" },
  },
  {
    method: "POST",
    path: "/api/knowledge/lifecycle",
    body: { docId: "x", status: "revoked" },
  },
  {
    method: "POST",
    path: "/api/calc",
    body: { op: "sum", values: [1, 2] },
  },
  {
    method: "POST",
    path: "/api/ai/providers",
    body: { provider: "ollama" },
  },
];

async function hit(entry) {
  const res = await fetch(`${base}${entry.path}`, {
    method: entry.method,
    headers: entry.body ? { "Content-Type": "application/json" } : undefined,
    body: entry.body ? JSON.stringify(entry.body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, text };
}

async function corsCheck() {
  const evil = "https://evil.example";
  const res = await fetch(`${base}/api/knowledge`, {
    method: "OPTIONS",
    headers: {
      Origin: evil,
      "Access-Control-Request-Method": "GET",
    },
  });
  const allow = res.headers.get("access-control-allow-origin");
  return {
    status: res.status,
    allowOrigin: allow,
    pass: allow !== evil && allow !== "*",
  };
}

async function main() {
  const results = [];
  for (const entry of PROTECTED) {
    const r = await hit(entry);
    const expected = entry.expectStatuses || [401];
    const pass = expected.includes(r.status);
    results.push({
      id: `${entry.method} ${entry.path}`,
      pass,
      status: r.status,
      body: r.text.slice(0, 120),
    });
  }
  const cors = await corsCheck();
  results.push({
    id: "CORS reject evil origin",
    pass: cors.pass,
    status: cors.status,
    body: `ACAO=${cors.allowOrigin || "(none)"}`,
  });

  const failed = results.filter((r) => !r.pass);
  for (const r of results) {
    console.log(`${r.pass ? "PASS" : "FAIL"} ${r.id} → ${r.status} ${r.body}`);
  }
  console.log(`summary passed=${results.length - failed.length}/${results.length}`);
  if (failed.length) process.exit(2);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
