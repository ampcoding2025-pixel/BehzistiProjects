import { getAppSetting, setAppSetting } from "@/lib/auth/panel-store";
import {
  DISKETTE_PART_SIZE,
  MOHEB_MAX_ROWS,
} from "@/lib/lab/diskette-part-size";

export const MOHEB_PART_SIZE_KEY = "moheb.partSize";

export function isMohebExportFormat(format: string) {
  return format === "moheb-xlsx" || format === "moheb-csv";
}

export function clampMohebPartSize(value: unknown) {
  const size = Math.floor(Number(value) || 0);
  if (!Number.isFinite(size) || size < 1) return DISKETTE_PART_SIZE;
  return Math.min(MOHEB_MAX_ROWS, size);
}

/** Admin default for Moheb diskette partitions. Falls back to 19,500. */
export async function loadMohebPartSize() {
  const raw = await getAppSetting(MOHEB_PART_SIZE_KEY);
  if (raw == null || raw === "") return DISKETTE_PART_SIZE;
  return clampMohebPartSize(raw);
}

export async function saveMohebPartSize(value: unknown, actor?: string) {
  const size = Math.floor(Number(value) || 0);
  if (!Number.isInteger(size) || size < 1 || size > MOHEB_MAX_ROWS) {
    throw new Error(
      `اندازه پارتیشن محب باید بین ۱ و ${MOHEB_MAX_ROWS.toLocaleString("fa-IR")} باشد`,
    );
  }
  await setAppSetting(MOHEB_PART_SIZE_KEY, String(size), actor);
  return size;
}
