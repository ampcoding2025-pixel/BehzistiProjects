export type MostamariExportProgressStatus =
  | "preparing"
  | "streaming"
  | "complete"
  | "failed"
  | "cancelled";

type StoredProgress = {
  id: string;
  username: string;
  trId: number;
  status: MostamariExportProgressStatus;
  bytesProduced: number;
  estimatedBytes: number | null;
  rows: number | null;
  parts: number | null;
  updatedAt: number;
};

export type MostamariExportProgress = Omit<StoredProgress, "username" | "id" | "updatedAt">;

type ProgressGlobal = typeof globalThis & {
  __mostamariExportProgress?: Map<string, StoredProgress>;
};

const globalForProgress = globalThis as ProgressGlobal;
const progressStore =
  globalForProgress.__mostamariExportProgress ??
  (globalForProgress.__mostamariExportProgress = new Map());
const PROGRESS_TTL_MS = 15 * 60 * 1000;

function removeExpiredProgress() {
  const cutoff = Date.now() - PROGRESS_TTL_MS;
  for (const [id, progress] of progressStore) {
    if (progress.updatedAt < cutoff) progressStore.delete(id);
  }
}

export function isValidMostamariExportProgressId(id: string) {
  return /^[a-zA-Z0-9_-]{8,128}$/.test(id);
}

export function beginMostamariExportProgress(
  id: string,
  username: string,
  trId: number,
) {
  removeExpiredProgress();
  progressStore.set(id, {
    id,
    username,
    trId,
    status: "preparing",
    bytesProduced: 0,
    estimatedBytes: null,
    rows: null,
    parts: null,
    updatedAt: Date.now(),
  });
}

export function updateMostamariExportProgress(
  id: string | null,
  update: Partial<
    Pick<
      StoredProgress,
      | "status"
      | "bytesProduced"
      | "estimatedBytes"
      | "rows"
      | "parts"
    >
  >,
) {
  if (!id) return;
  const progress = progressStore.get(id);
  if (!progress) return;
  progressStore.set(id, {
    ...progress,
    ...update,
    updatedAt: Date.now(),
  });
}

export function readMostamariExportProgress(
  id: string,
  username: string,
): MostamariExportProgress | null {
  removeExpiredProgress();
  const progress = progressStore.get(id);
  if (!progress || progress.username !== username) return null;
  const { status, bytesProduced, estimatedBytes, rows, parts, trId } = progress;
  return { status, bytesProduced, estimatedBytes, rows, parts, trId };
}
