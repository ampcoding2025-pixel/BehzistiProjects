import { mkdir, rename, writeFile } from "fs/promises";
import path from "path";
import { randomBytes } from "crypto";

/** Write JSON atomically (temp file + rename) to reduce corruption risk. */
export async function writeJsonAtomic(filePath: string, data: unknown): Promise<void> {
  const dir = path.dirname(filePath);
  await mkdir(dir, { recursive: true });
  const tmp = path.join(
    dir,
    `.${path.basename(filePath)}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`,
  );
  const payload = JSON.stringify(data, null, 2);
  await writeFile(tmp, payload, "utf8");
  await rename(tmp, filePath);
}

export function runtimeDir(): string {
  return path.join(process.cwd(), "data", "runtime");
}

export function backupsDir(): string {
  return path.join(process.cwd(), "data", "backups");
}
