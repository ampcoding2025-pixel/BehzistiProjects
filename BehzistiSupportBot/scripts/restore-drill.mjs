/**
 * P0-09 — Backup then restore into an isolated drill folder (does not overwrite live runtime).
 * Run: npm run backup:restore-drill
 *
 * Proves RTO path: backup exists → files restorable → manifest verified.
 * For a live restore: stop app, copy backup files into data/runtime.
 */
import { cp, mkdir, readdir, readFile, writeFile, stat } from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import { spawn } from "child_process";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const backups = path.join(root, "data", "backups");
const drills = path.join(backups, "restore-drills");

function runBackup() {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(root, "scripts", "backup-runtime.mjs")], {
      cwd: root,
      stdio: "inherit",
    });
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`backup exit ${code}`))));
  });
}

async function latestBackupDir() {
  const entries = await readdir(backups);
  const dirs = [];
  for (const name of entries) {
    if (!name.startsWith("runtime-")) continue;
    const full = path.join(backups, name);
    const info = await stat(full);
    if (info.isDirectory()) dirs.push({ name, full, mtime: info.mtimeMs });
  }
  dirs.sort((a, b) => b.mtime - a.mtime);
  return dirs[0] || null;
}

async function main() {
  await runBackup();
  const latest = await latestBackupDir();
  if (!latest) {
    console.error("No backup directory found");
    process.exit(1);
  }

  const manifest = JSON.parse(
    await readFile(path.join(latest.full, "MANIFEST.json"), "utf8"),
  );
  const drillId = `drill-${new Date().toISOString().replace(/[:.]/g, "-")}`;
  const dest = path.join(drills, drillId);
  await mkdir(dest, { recursive: true });

  const restored = [];
  for (const name of manifest.files || []) {
    await cp(path.join(latest.full, name), path.join(dest, name));
    restored.push(name);
  }

  const report = {
    drilledAt: new Date().toISOString(),
    sourceBackup: latest.full,
    restoreTarget: dest,
    restoredFiles: restored,
    rtoNote: "Isolated drill completed without touching live data/runtime",
    liveRestoreSteps: [
      "Stop the Next.js process",
      `Copy files from ${latest.full} into data/runtime`,
      "Start the app and spot-check /api/audit + a known session",
    ],
    pass: restored.length === (manifest.files || []).length,
  };
  await writeFile(path.join(dest, "DRILL_REPORT.json"), JSON.stringify(report, null, 2), "utf8");
  console.log(JSON.stringify(report, null, 2));
  process.exit(report.pass ? 0 : 2);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
