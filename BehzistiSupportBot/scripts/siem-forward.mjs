/**
 * P0-08 — Forward new audit.jsonl lines to a SIEM webhook.
 * Run once: npm run siem:forward
 * Loop:     SIEM_FORWARD_INTERVAL_MS=60000 npm run siem:forward
 *
 * Env:
 *   SIEM_WEBHOOK_URL (required)
 *   SIEM_WEBHOOK_TOKEN (optional Bearer)
 *   SIEM_BATCH_SIZE (default 50)
 */
import { readFile, writeFile, mkdir } from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const auditPath = path.join(root, "data", "runtime", "audit.jsonl");
const cursorPath = path.join(root, "data", "runtime", "siem-cursor.json");
const url = (process.env.SIEM_WEBHOOK_URL || "").trim();
const token = (process.env.SIEM_WEBHOOK_TOKEN || "").trim();
const batchSize = Number(process.env.SIEM_BATCH_SIZE || 50);
const interval = Number(process.env.SIEM_FORWARD_INTERVAL_MS || 0);

async function loadCursor() {
  try {
    return JSON.parse(await readFile(cursorPath, "utf8"));
  } catch {
    return { offsetBytes: 0, lastId: null, forwarded: 0 };
  }
}

async function saveCursor(cursor) {
  await mkdir(path.dirname(cursorPath), { recursive: true });
  await writeFile(cursorPath, JSON.stringify(cursor, null, 2), "utf8");
}

async function forwardOnce() {
  if (!url) {
    console.error("SIEM_WEBHOOK_URL is required");
    return { ok: false, error: "missing_url" };
  }

  let raw = "";
  try {
    raw = await readFile(auditPath, "utf8");
  } catch {
    console.log("no audit file yet");
    return { ok: true, sent: 0 };
  }

  const cursor = await loadCursor();
  const slice = raw.slice(cursor.offsetBytes || 0);
  if (!slice.trim()) {
    console.log("no new audit events");
    return { ok: true, sent: 0 };
  }

  const lines = slice.split("\n").filter(Boolean);
  const batch = lines.slice(0, batchSize);
  const events = [];
  for (const line of batch) {
    try {
      events.push(JSON.parse(line));
    } catch {
      /* skip */
    }
  }
  if (!events.length) {
    cursor.offsetBytes = (cursor.offsetBytes || 0) + Buffer.byteLength(batch.join("\n") + "\n");
    await saveCursor(cursor);
    return { ok: true, sent: 0 };
  }

  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      "X-Behzisti-Source": "support-bot-audit",
    },
    body: JSON.stringify({
      source: "behzisti-support-bot",
      count: events.length,
      events,
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    console.error("SIEM webhook failed", res.status, text.slice(0, 200));
    return { ok: false, status: res.status };
  }

  const consumed = batch.join("\n") + (slice.endsWith("\n") || lines.length > batch.length ? "\n" : "");
  cursor.offsetBytes = (cursor.offsetBytes || 0) + Buffer.byteLength(consumed, "utf8");
  cursor.lastId = events[events.length - 1]?.id || cursor.lastId;
  cursor.forwarded = (cursor.forwarded || 0) + events.length;
  cursor.updatedAt = new Date().toISOString();
  await saveCursor(cursor);
  console.log(`forwarded=${events.length} total=${cursor.forwarded}`);
  return { ok: true, sent: events.length };
}

async function main() {
  if (interval > 0) {
    console.log(`SIEM forward loop every ${interval}ms`);
    for (;;) {
      await forwardOnce();
      await new Promise((r) => setTimeout(r, interval));
    }
  } else {
    const result = await forwardOnce();
    process.exit(result.ok ? 0 : 2);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
