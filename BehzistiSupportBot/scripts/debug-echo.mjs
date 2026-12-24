import { createRequire } from "module";
import { writeFileSync } from "fs";

// Use compiled path via dynamic import of ts through tsx register is hard;
// call HTTP API instead and also inspect sessions.

const q = process.argv[2] || "زیرمجموعه های d450 را با توضیحاتش بهم بده";
const res = await fetch("http://127.0.0.1:3030/api/chat", {
  method: "POST",
  headers: { "Content-Type": "application/json", "X-App-Id": "behzisti-portal" },
  body: JSON.stringify({
    message: q,
    appId: "behzisti-portal",
    locale: "fa",
    userLabel: "echo-debug",
  }),
});
const data = await res.json();
const content = data.message?.content || data.error || "";
const out = {
  status: res.status,
  provider: data.provider,
  exactEcho: content.trim() === q.trim(),
  startsWithQ: content.trim().startsWith(q.trim()),
  contentPreview: content.slice(0, 500),
  skillsApplied: data.skillsApplied,
  confidence: data.message?.confidence,
  sources: data.message?.sources?.slice?.(0, 3),
};
writeFileSync("scripts/debug-echo-out.json", JSON.stringify(out, null, 2), "utf8");
console.log(JSON.stringify(out, null, 2));
