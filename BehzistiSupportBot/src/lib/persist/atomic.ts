import { copyFile, mkdir, rename, unlink, writeFile } from "fs/promises";
import path from "path";
import { randomBytes } from "crypto";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableFsError(err: unknown): boolean {
  const code = (err as NodeJS.ErrnoException | undefined)?.code;
  return (
    code === "EPERM" ||
    code === "EEXIST" ||
    code === "EBUSY" ||
    code === "EACCES" ||
    code === "ENOTEMPTY"
  );
}

/**
 * Replace dest with tmp. Windows rename-over-existing fails with EPERM under
 * concurrent readers/writers, so retry and then fall back to copy.
 */
export async function replaceFile(tmp: string, dest: string): Promise<void> {
  let last: unknown;
  for (let attempt = 0; attempt < 10; attempt++) {
    try {
      await rename(tmp, dest);
      return;
    } catch (err) {
      last = err;
      if (!isRetryableFsError(err)) break;
      await sleep(15 * (attempt + 1));
    }
  }
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      await copyFile(tmp, dest);
      await unlink(tmp).catch(() => undefined);
      return;
    } catch (err) {
      last = err;
      if (!isRetryableFsError(err)) throw err;
      await sleep(20 * (attempt + 1));
    }
  }
  await unlink(tmp).catch(() => undefined);
  throw last instanceof Error ? last : new Error("REPLACE_FAILED");
}

/** Write a file atomically enough for concurrent Windows readers. */
export async function writeFileAtomic(filePath: string, payload: string): Promise<void> {
  const dir = path.dirname(filePath);
  await mkdir(dir, { recursive: true });
  const tmp = path.join(
    dir,
    `.${path.basename(filePath)}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`,
  );
  try {
    await writeFile(tmp, payload, "utf8");
    await replaceFile(tmp, filePath);
  } catch (err) {
    await unlink(tmp).catch(() => undefined);
    throw err;
  }
}

/** Write JSON atomically (temp file + replace) to reduce corruption risk. */
export async function writeJsonAtomic(filePath: string, data: unknown): Promise<void> {
  await writeFileAtomic(filePath, JSON.stringify(data, null, 2));
}

export function runtimeDir(): string {
  return path.join(process.cwd(), "data", "runtime");
}

export function backupsDir(): string {
  return path.join(process.cwd(), "data", "backups");
}
