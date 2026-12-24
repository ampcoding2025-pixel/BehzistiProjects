/**
 * Daily-style backup of data/runtime → data/backups/runtime-YYYYMMDD-HHMMSS/
 * Run: npm run backup
 * Schedule with Task Scheduler / cron for RPO evidence.
 */
import { cp, mkdir, readdir, stat, writeFile } from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const runtime = path.join(root, "data", "runtime");
const backups = path.join(root, "data", "backups");

function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

async function main() {
  await mkdir(backups, { recursive: true });
  const id = stamp();
  const dest = path.join(backups, `runtime-${id}`);
  await mkdir(dest, { recursive: true });

  let copied = [];
  try {
    const entries = await readdir(runtime);
    for (const name of entries) {
      if (name.startsWith(".")) continue;
      const from = path.join(runtime, name);
      const info = await stat(from);
      if (!info.isFile()) continue;
      await cp(from, path.join(dest, name));
      copied.push(name);
    }
  } catch (err) {
    if (err && err.code === "ENOENT") {
      console.warn("No data/runtime yet — created empty backup marker.");
    } else {
      throw err;
    }
  }

  const manifest = {
    createdAt: new Date().toISOString(),
    source: runtime,
    destination: dest,
    files: copied,
    note: "Restore by copying files back into data/runtime (stop the app first).",
  };
  await writeFile(path.join(dest, "MANIFEST.json"), JSON.stringify(manifest, null, 2), "utf8");
  console.log(`Backup OK → ${dest}`);
  console.log(`Files: ${copied.join(", ") || "(none)"}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
