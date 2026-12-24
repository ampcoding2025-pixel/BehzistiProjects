import { ensureAppSchema, getAppPool, getAppSql } from "@/lib/db/app-db";
import { DISKETTE_PART_SIZE } from "@/lib/lab/diskette-part-size";
import {
  listMostamariMohebPartitionKeys,
  type MostamariExportIbnScope,
  type MostamariExportNationScope,
} from "@/lib/lab/mostamari-export";
import {
  listYaraneMohebPartitionKeys,
  type YaraneExportIbnScope,
  type YaraneExportNationScope,
} from "@/lib/lab/yarane-export";

export { DISKETTE_PART_SIZE };

export type DisketteFamily = "yarane" | "mostamari";

export type PartitionKey = {
  key: string;
  sheba: string;
};

export type DiskettePartitionState = {
  partSize: number;
  partCount: number;
  format: string;
  ibnScope: string;
  nationScope: string;
  rejectedParts: number[];
  recheckPending: boolean;
  redownloaded: boolean;
  downloadedAt: string | null;
};

type StoredPartition = DiskettePartitionState & {
  keys: PartitionKey[];
  retryKeys: Record<string, PartitionKey[]>;
  errorUploadedAt: string | null;
  redownloadedAt: string | null;
  recheckClearedAt: string | null;
};

const TABLE = "dbo.DisketteExportPartition";
let ready: Promise<void> | null = null;

function shebaKey(value: unknown) {
  return String(value || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

async function ensureTable() {
  if (!ready) {
    ready = (async () => {
      await ensureAppSchema();
      const pool = await getAppPool();
      await pool.request().query(`
        IF OBJECT_ID(N'${TABLE}', N'U') IS NULL
        BEGIN
          CREATE TABLE ${TABLE} (
            Family nvarchar(20) NOT NULL,
            TransactionId int NOT NULL,
            PartSize int NOT NULL,
            PartCount int NOT NULL,
            Format nvarchar(40) NOT NULL,
            IbnScope nvarchar(20) NOT NULL,
            NationScope nvarchar(20) NOT NULL,
            KeysJson nvarchar(max) NOT NULL,
            RetryJson nvarchar(max) NULL,
            RejectedParts nvarchar(400) NULL,
            ErrorUploadedAt datetime NULL,
            RedownloadedAt datetime NULL,
            RecheckClearedAt datetime NULL,
            DownloadedAt datetime NOT NULL CONSTRAINT DF_DisketteExportPartition_At DEFAULT (GETDATE()),
            CONSTRAINT PK_DisketteExportPartition PRIMARY KEY (Family, TransactionId)
          );
        END
      `);
    })().catch((err) => {
      ready = null;
      throw err;
    });
  }
  await ready;
}

function parseParts(raw: unknown): number[] {
  return String(raw || "")
    .split(",")
    .map((item) => Math.floor(Number(item)))
    .filter((item) => item >= 1);
}

function parseKeys(raw: unknown): PartitionKey[] {
  try {
    const parsed = JSON.parse(String(raw || "[]")) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => {
        const row = item as { key?: unknown; sheba?: unknown };
        return { key: String(row.key || ""), sheba: shebaKey(row.sheba) };
      })
      .filter((item) => item.key);
  } catch {
    return [];
  }
}

function parseRetry(raw: unknown): Record<string, PartitionKey[]> {
  try {
    const parsed = JSON.parse(String(raw || "{}")) as Record<string, unknown>;
    const out: Record<string, PartitionKey[]> = {};
    for (const [part, keys] of Object.entries(parsed || {})) {
      out[part] = parseKeys(JSON.stringify(keys));
    }
    return out;
  } catch {
    return {};
  }
}

function iso(value: unknown): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function publicState(row: StoredPartition): DiskettePartitionState {
  const rejected = row.rejectedParts;
  const redownloaded = !!row.redownloadedAt && (!row.errorUploadedAt || row.redownloadedAt >= row.errorUploadedAt);
  const cleared = !!row.recheckClearedAt && (!row.errorUploadedAt || row.recheckClearedAt >= row.errorUploadedAt);
  return {
    partSize: row.partSize,
    partCount: row.partCount,
    format: row.format,
    ibnScope: row.ibnScope,
    nationScope: row.nationScope,
    rejectedParts: rejected,
    redownloaded,
    recheckPending: rejected.length > 0 && !cleared,
    downloadedAt: row.downloadedAt,
  };
}

async function readStored(family: DisketteFamily, trId: number): Promise<StoredPartition | null> {
  await ensureTable();
  const pool = await getAppPool();
  const sql = await getAppSql();
  const req = pool.request();
  req.input("family", sql.NVarChar, family);
  req.input("trId", sql.Int, trId);
  const rs = await req.query(`
    SELECT PartSize, PartCount, Format, IbnScope, NationScope, KeysJson, RetryJson,
           RejectedParts, ErrorUploadedAt, RedownloadedAt, RecheckClearedAt, DownloadedAt
    FROM ${TABLE}
    WHERE Family = @family AND TransactionId = @trId
  `);
  const row = rs.recordset[0] as Record<string, unknown> | undefined;
  if (!row) return null;
  return {
    partSize: Number(row.PartSize) || DISKETTE_PART_SIZE,
    partCount: Number(row.PartCount) || 1,
    format: String(row.Format || ""),
    ibnScope: String(row.IbnScope || "all"),
    nationScope: String(row.NationScope || "all"),
    keys: parseKeys(row.KeysJson),
    retryKeys: parseRetry(row.RetryJson),
    rejectedParts: parseParts(row.RejectedParts),
    errorUploadedAt: iso(row.ErrorUploadedAt),
    redownloadedAt: iso(row.RedownloadedAt),
    recheckClearedAt: iso(row.RecheckClearedAt),
    redownloaded: false,
    recheckPending: false,
    downloadedAt: iso(row.DownloadedAt),
  };
}

export async function loadDiskettePartition(
  family: DisketteFamily,
  trId: number,
): Promise<DiskettePartitionState | null> {
  const stored = await readStored(family, trId);
  return stored ? publicState(stored) : null;
}

export async function loadDiskettePartitionKeys(
  family: DisketteFamily,
  trId: number,
): Promise<StoredPartition | null> {
  return readStored(family, trId);
}

export async function recordDiskettePartition(opts: {
  family: DisketteFamily;
  trId: number;
  partSize: number;
  format: string;
  ibnScope: string;
  nationScope: string;
  draft: boolean;
}): Promise<void> {
  const partSize = Math.max(1, Math.floor(opts.partSize) || DISKETTE_PART_SIZE);
  const keys =
    opts.family === "yarane"
      ? await listYaraneMohebPartitionKeys(opts.trId, opts.ibnScope as YaraneExportIbnScope, {
          payTable: opts.draft ? "dbo.PayedMakeOvers_Draft" : "dbo.PayedMakeOvers",
          nationScope: opts.nationScope as YaraneExportNationScope,
        })
      : await listMostamariMohebPartitionKeys(
          opts.trId,
          opts.ibnScope as MostamariExportIbnScope,
          opts.nationScope as MostamariExportNationScope,
          { preferDraft: opts.draft },
        );
  const partCount = Math.max(1, Math.ceil(Math.max(keys.length, 1) / partSize));
  await ensureTable();
  const pool = await getAppPool();
  const sql = await getAppSql();
  const req = pool.request();
  req.input("family", sql.NVarChar, opts.family);
  req.input("trId", sql.Int, opts.trId);
  req.input("partSize", sql.Int, partSize);
  req.input("partCount", sql.Int, partCount);
  req.input("format", sql.NVarChar, opts.format);
  req.input("ibn", sql.NVarChar, opts.ibnScope || "all");
  req.input("nation", sql.NVarChar, opts.nationScope || "all");
  req.input("keys", sql.NVarChar, JSON.stringify(keys));
  await req.query(`
    MERGE ${TABLE} AS target
    USING (SELECT @family AS Family, @trId AS TransactionId) AS src
      ON target.Family = src.Family AND target.TransactionId = src.TransactionId
    WHEN MATCHED THEN UPDATE SET
      PartSize = @partSize,
      PartCount = @partCount,
      Format = @format,
      IbnScope = @ibn,
      NationScope = @nation,
      KeysJson = @keys,
      RetryJson = NULL,
      RejectedParts = NULL,
      ErrorUploadedAt = NULL,
      RedownloadedAt = NULL,
      RecheckClearedAt = NULL,
      DownloadedAt = GETDATE()
    WHEN NOT MATCHED THEN INSERT
      (Family, TransactionId, PartSize, PartCount, Format, IbnScope, NationScope, KeysJson, DownloadedAt)
      VALUES (@family, @trId, @partSize, @partCount, @format, @ibn, @nation, @keys, GETDATE());
  `);
}

export function partFromFilename(name: string): number {
  const match = String(name || "").match(/par0*(\d+)/i);
  return match ? Math.floor(Number(match[1])) || 0 : 0;
}

function keysForMatch(stored: StoredPartition, hintedPart: number): {
  keys: PartitionKey[];
  partSize: number;
  basePart: number;
} {
  if (stored.recheckPending && hintedPart >= 1 && stored.retryKeys[String(hintedPart)]?.length) {
    return {
      keys: stored.retryKeys[String(hintedPart)]!,
      partSize: stored.retryKeys[String(hintedPart)]!.length || stored.partSize,
      basePart: hintedPart,
    };
  }
  return { keys: stored.keys, partSize: stored.partSize, basePart: 0 };
}

function locatePart(
  fileRow: number,
  sheba: string,
  keys: PartitionKey[],
  partSize: number,
  hintedPart: number,
  headerShift: number,
): number | null {
  const local = fileRow + headerShift;
  if (local <= 0 || !sheba) return null;
  const parts = hintedPart >= 1 ? [hintedPart] : Array.from({ length: Math.ceil(keys.length / partSize) }, (_, i) => i + 1);
  const hits: number[] = [];
  for (const part of parts) {
    const index = hintedPart >= 1 && keys.length <= partSize ? local - 1 : (part - 1) * partSize + local - 1;
    const row = keys[index];
    if (row?.sheba && row.sheba === sheba) hits.push(hintedPart >= 1 && keys.length <= partSize ? hintedPart : part);
  }
  if (hits.length === 1) return hits[0]!;
  if (fileRow > partSize) {
    const global = keys[fileRow + headerShift - 1];
    if (global?.sheba === sheba) return Math.floor((fileRow + headerShift - 1) / partSize) + 1;
  }
  return hits[0] ?? null;
}

export function assignMohebParts(
  errors: Array<{ disketteRow: number | null; sheba: string; partHint?: number }>,
  stored: StoredPartition | null,
): Array<{ partNo: number | null; partRow: number | null; partSize: number | null }> {
  if (!stored || stored.partSize <= 0) {
    return errors.map(() => ({ partNo: null, partRow: null, partSize: null }));
  }
  const shifts = [0, -1];
  let bestShift = 0;
  let bestHits = -1;
  for (const shift of shifts) {
    let hits = 0;
    for (const err of errors) {
      if (!err.disketteRow || !err.sheba) continue;
      const scope = keysForMatch(stored, err.partHint || 0);
      if (locatePart(err.disketteRow, shebaKey(err.sheba), scope.keys, scope.partSize, err.partHint || 0, shift)) {
        hits += 1;
      }
    }
    if (hits > bestHits) {
      bestHits = hits;
      bestShift = shift;
    }
  }
  return errors.map((err) => {
    if (!err.disketteRow) return { partNo: err.partHint || null, partRow: null, partSize: stored.partSize };
    let hint = err.partHint || 0;
    if (!hint && stored.recheckPending) {
      const retryHits = stored.rejectedParts.filter((part) => {
        const keys = stored.retryKeys[String(part)] || [];
        return !!locatePart(err.disketteRow!, shebaKey(err.sheba), keys, keys.length || stored.partSize, part, bestShift);
      });
      if (retryHits.length === 1) hint = retryHits[0]!;
    }
    const scope = keysForMatch(stored, hint);
    const partNo = locatePart(
      err.disketteRow,
      shebaKey(err.sheba),
      scope.keys,
      scope.partSize,
      hint,
      bestShift,
    );
    const local = err.disketteRow + bestShift;
    return {
      partNo,
      partRow: local > 0 ? local : null,
      partSize: stored.partSize,
    };
  });
}

export async function markMohebPartsRejected(
  family: DisketteFamily,
  trId: number,
  parts: number[],
): Promise<void> {
  const unique = [...new Set(parts.filter((part) => part >= 1))].sort((a, b) => a - b);
  if (!unique.length) return;
  await ensureTable();
  const pool = await getAppPool();
  const sql = await getAppSql();
  const req = pool.request();
  req.input("family", sql.NVarChar, family);
  req.input("trId", sql.Int, trId);
  req.input("parts", sql.NVarChar, unique.join(","));
  await req.query(`
    UPDATE ${TABLE}
    SET RejectedParts = @parts,
        ErrorUploadedAt = GETDATE(),
        RecheckClearedAt = NULL
    WHERE Family = @family AND TransactionId = @trId
  `);
}

export async function markMohebPartsRedownloaded(
  family: DisketteFamily,
  trId: number,
  retryKeys: Record<string, PartitionKey[]>,
): Promise<void> {
  await ensureTable();
  const pool = await getAppPool();
  const sql = await getAppSql();
  const req = pool.request();
  req.input("family", sql.NVarChar, family);
  req.input("trId", sql.Int, trId);
  req.input("retry", sql.NVarChar, JSON.stringify(retryKeys));
  await req.query(`
    UPDATE ${TABLE}
    SET RetryJson = @retry,
        RedownloadedAt = GETDATE()
    WHERE Family = @family AND TransactionId = @trId
  `);
}

export async function clearMohebPartitionRecheck(
  family: DisketteFamily,
  trId: number,
): Promise<DiskettePartitionState | null> {
  const stored = await readStored(family, trId);
  if (!stored) return null;
  if (!stored.rejectedParts.length) return publicState(stored);
  const state = publicState(stored);
  if (!state.redownloaded) {
    throw new Error("ابتدا پارتیشن‌های خطادار را دوباره دانلود کنید");
  }
  await ensureTable();
  const pool = await getAppPool();
  const sql = await getAppSql();
  const req = pool.request();
  req.input("family", sql.NVarChar, family);
  req.input("trId", sql.Int, trId);
  await req.query(`
    UPDATE ${TABLE}
    SET RecheckClearedAt = GETDATE()
    WHERE Family = @family AND TransactionId = @trId
  `);
  return loadDiskettePartition(family, trId);
}

export function slicePartitionKeys(keys: PartitionKey[], partSize: number, part: number): PartitionKey[] {
  const start = (part - 1) * partSize;
  return keys.slice(start, start + partSize);
}
