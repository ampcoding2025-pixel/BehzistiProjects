/**
 * P2-09 — Conversation retention job (default 12 months).
 * Soft-archives old sessions from data/runtime/sessions.json into
 * data/runtime/sessions-archive/ and deletes from active store.
 *
 * Run: npm run retention
 * Env: RETENTION_DAYS=365  RETENTION_DRY_RUN=true
 */
import { mkdir, readFile, writeFile, rename } from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const runtime = path.join(root, "data", "runtime");
const sessionsFile = path.join(runtime, "sessions.json");
const archiveDir = path.join(runtime, "sessions-archive");
const days = Number(process.env.RETENTION_DAYS || 365);
const dryRun = (process.env.RETENTION_DRY_RUN || "").toLowerCase() === "true";
const legalHoldIds = new Set(
  (process.env.RETENTION_LEGAL_HOLD_IDS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
);

async function main() {
  const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
  let store;
  try {
    store = JSON.parse(await readFile(sessionsFile, "utf8"));
  } catch {
    console.log("no sessions file");
    process.exit(0);
  }

  const keep = {};
  const archive = {};
  for (const [id, session] of Object.entries(store.sessions || {})) {
    if (legalHoldIds.has(id)) {
      keep[id] = session;
      continue;
    }
    const updated = Date.parse(session.updatedAt || session.createdAt || 0);
    if (Number.isFinite(updated) && updated < cutoff) {
      archive[id] = session;
    } else {
      keep[id] = session;
    }
  }

  const report = {
    at: new Date().toISOString(),
    retentionDays: days,
    dryRun,
    archived: Object.keys(archive).length,
    remaining: Object.keys(keep).length,
    legalHolds: [...legalHoldIds],
  };
  console.log(JSON.stringify(report, null, 2));

  if (dryRun || !Object.keys(archive).length) process.exit(0);

  await mkdir(archiveDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const archiveFile = path.join(archiveDir, `sessions-${stamp}.json`);
  await writeFile(archiveFile, JSON.stringify({ sessions: archive }, null, 2), "utf8");

  const tmp = path.join(runtime, `sessions-retention-${stamp}.tmp`);
  await writeFile(tmp, JSON.stringify({ sessions: keep }, null, 2), "utf8");
  await rename(tmp, sessionsFile);
  console.log(`archived → ${archiveFile}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
