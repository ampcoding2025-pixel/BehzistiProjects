import { createWriteStream } from "fs";
import { once } from "events";
import path from "path";
import { getReadPool, sql } from "@/lib/db/pool";
import {
  resolveMostamariPayTable,
  type ResolvePayTableOpts,
} from "@/lib/lab/calc-draft";
import {
  mostamariNotPaidColumnsPresent,
  sqlIsPayable,
} from "@/lib/lab/pay-not-paid";
import { yaraneDisketteUncRoot } from "@/lib/lab/yarane-export";
import type { MostamariExportIbnScope } from "@/lib/mostamari/export-formats";

/** Larger batches + keyset pagination keep diskette export moving on ~1.5M rows. */
const BATCH = 20_000;

function normalizeIbnScope(scope?: string | null): MostamariExportIbnScope {
  if (scope === "with-ibn" || scope === "without-ibn" || scope === "all") {
    return scope;
  }
  return "all";
}

function ibnScopeSql(scope: MostamariExportIbnScope): string {
  if (scope === "with-ibn") {
    return `AND i.ShebaNumber IS NOT NULL AND LTRIM(RTRIM(i.ShebaNumber)) <> N'' AND LOWER(LTRIM(RTRIM(i.ShebaNumber))) <> N'null'`;
  }
  if (scope === "without-ibn") {
    return `AND (i.ShebaNumber IS NULL OR LTRIM(RTRIM(i.ShebaNumber)) = N'' OR LOWER(LTRIM(RTRIM(i.ShebaNumber))) = N'null')`;
  }
  return "";
}

/**
 * Armaghan bank diskette record — same as dbo.Export BCP:
 *
 *   ltrim(rtrim(str(1)))
 *   + right(REPLACE(STR(0,15),SPACE(1),0)+ltrim(rtrim(AccountNumber)),15)
 *   + right(REPLACE(STR(0,14),SPACE(1),0)+ltrim(rtrim(str(money))),14)
 *
 * → 30 chars: `1` + account(15 zero-pad) + money(14 zero-pad)
 */
export function formatMostamariBankRecord(
  accountNumber: unknown,
  money: unknown,
): string {
  const acc = String(accountNumber ?? "").trim();
  const mon = String(Math.trunc(Number(money) || 0));
  const acc15 = `${"0".repeat(15)}${acc}`.slice(-15);
  const mon14 = `${"0".repeat(14)}${mon}`.slice(-14);
  return `1${acc15}${mon14}`;
}

/** Default name pattern for PayedTransaction.FileName / Diskette download. */
export function mostamariBankFilename(
  trId: number,
  ibnScope: MostamariExportIbnScope = "all",
  part?: { part: number; parts: number },
) {
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const suffix = ibnScope === "all" ? "all" : ibnScope;
  const partSuffix =
    part && part.parts > 1
      ? `-par${String(part.part).padStart(2, "0")}`
      : "";
  return `mostamari-bank-${trId}-${suffix}-${stamp}${partSuffix}.txt`;
}

/**
 * Stream Armaghan-format bank diskette lines for a PayedTransaction.
 * After approve: live. Before approve (preferDraft): PayedContinusPayment_Draft.
 * Keyset on Id (no OFFSET) — much faster on large transactions.
 */
export async function countMostamariBankRows(
  trId: number,
  ibnScope: MostamariExportIbnScope = "all",
  tableOpts?: ResolvePayTableOpts,
): Promise<number> {
  if (!Number.isFinite(trId) || trId <= 0) return 0;
  const scope = normalizeIbnScope(ibnScope);
  const scopePred = ibnScopeSql(scope);
  const needsIbn = scope !== "all";
  const payTable = await resolveMostamariPayTable(trId, tableOpts);
  const hasNotPaid = await mostamariNotPaidColumnsPresent().catch(() => false);
  const payablePred = hasNotPaid ? `AND ${sqlIsPayable("p")}` : "";
  const { mohebReturnDraftFilter } = await import("@/lib/lab/moheb-return");
  const mohebPred = await mohebReturnDraftFilter("mostamari", payTable, "p");
  const pool = await getReadPool();
  const req = pool.request();
  req.timeout = 60_000;
  req.input("id", sql.Int, trId);
  const rs = await req.query(
    needsIbn
      ? `
      SELECT COUNT_BIG(*) AS cnt
      FROM ${payTable} AS p WITH (NOLOCK)
      LEFT JOIN dbo.IBN_AccountNumber_Calculate AS i WITH (NOLOCK)
        ON i.AccountNumber = p.AccountNumber
      WHERE p.TransactionId = @id
        ${payablePred}
        ${mohebPred}
        ${scopePred}
    `
      : `
      SELECT COUNT_BIG(*) AS cnt
      FROM ${payTable} AS p WITH (NOLOCK)
      WHERE p.TransactionId = @id
        ${payablePred}
        ${mohebPred}
    `,
  );
  return Number(rs.recordset[0]?.cnt || 0);
}

export async function* iterateMostamariBankDiskette(
  trId: number,
  ibnScope: MostamariExportIbnScope = "all",
  tableOpts?: ResolvePayTableOpts,
  window?: { offset: number; limit: number } | null,
): AsyncGenerator<string, void, unknown> {
  if (!Number.isFinite(trId) || trId <= 0) {
    throw new Error("TransactionId نامعتبر");
  }
  const scope = normalizeIbnScope(ibnScope);
  const scopePred = ibnScopeSql(scope);
  const needsIbn = scope !== "all";
  const payTable = await resolveMostamariPayTable(trId, tableOpts);
  // Prefer IsNotPaid=0 when the column exists. On replicated 155 the ALTER
  // often fails (MStran trigger) — never reference a missing column in SQL
  // (that broke diskette download while یارانه, which skips this flag, worked).
  // Read-only column probe — do not ALTER during export.
  const hasNotPaid = await mostamariNotPaidColumnsPresent().catch(() => false);
  const payablePred = hasNotPaid ? `AND ${sqlIsPayable("p")}` : "";
  const { mohebReturnDraftFilter } = await import("@/lib/lab/moheb-return");
  const mohebPred = await mohebReturnDraftFilter("mostamari", payTable, "p");
  const pool = await getReadPool();
  let afterId = 0;
  let skipped = 0;
  let emitted = 0;
  const skip = Math.max(0, Math.floor(window?.offset || 0));
  const limit =
    window && window.limit > 0 ? Math.floor(window.limit) : Number.POSITIVE_INFINITY;

  for (;;) {
    if (emitted >= limit) break;
    const req = pool.request();
    req.timeout = 120_000;
    req.input("id", sql.Int, trId);
    req.input("afterId", sql.BigInt, afterId);
    req.input("pageSize", sql.Int, BATCH);

    const rs = await req.query(
      needsIbn
        ? `
      SELECT TOP (@pageSize)
        p.Id,
        p.PersonId,
        p.AccountNumber,
        p.Money
      FROM ${payTable} AS p WITH (NOLOCK)
      LEFT JOIN dbo.IBN_AccountNumber_Calculate AS i WITH (NOLOCK)
        ON i.AccountNumber = p.AccountNumber
      WHERE p.TransactionId = @id
        AND p.Id > @afterId
        ${payablePred}
        ${mohebPred}
        ${scopePred}
      ORDER BY p.Id
    `
        : `
      SELECT TOP (@pageSize)
        p.Id,
        p.PersonId,
        p.AccountNumber,
        p.Money
      FROM ${payTable} AS p WITH (NOLOCK)
      WHERE p.TransactionId = @id
        AND p.Id > @afterId
        ${payablePred}
        ${mohebPred}
      ORDER BY p.Id
    `,
    );

    const rows = rs.recordset as Array<{
      Id: number | string;
      PersonId: unknown;
      AccountNumber: unknown;
      Money: unknown;
    }>;
    if (!rows.length) break;

    let chunk = "";
    for (const row of rows) {
      if (skipped < skip) {
        skipped += 1;
        continue;
      }
      if (emitted >= limit) break;
      chunk += `${formatMostamariBankRecord(row.AccountNumber, row.Money)}\r\n`;
      emitted += 1;
    }
    if (chunk) yield chunk;

    afterId = Number(rows[rows.length - 1]!.Id);
    if (!Number.isFinite(afterId) || rows.length < BATCH) break;
    if (emitted >= limit) break;
  }
}

/**
 * Write Armaghan bank diskette to the same Diskette UNC as dbo.Export BCP.
 * Does not need xp_cmdshell — needs share write for the Node process.
 */
export async function writeMostamariArmaghanBankFile(
  trId: number,
  fileName: string,
): Promise<{ uncPath: string; bytes: number; ms: number }> {
  if (!Number.isFinite(trId) || trId <= 0) {
    throw new Error("TransactionId نامعتبر");
  }
  const safe = String(fileName || "").trim();
  if (!safe || /[\\/:*?"<>|]/.test(safe) || safe.includes("..")) {
    throw new Error("نام فایل دیسکت بانک نامعتبر است");
  }
  const uncPath = path.win32.join(yaraneDisketteUncRoot(), safe);
  const started = Date.now();
  const stream = createWriteStream(uncPath, { encoding: "ascii", flags: "w" });
  let bytes = 0;

  const write = async (chunk: string) => {
    bytes += Buffer.byteLength(chunk, "ascii");
    if (!stream.write(chunk)) {
      await once(stream, "drain");
    }
  };

  try {
    for await (const chunk of iterateMostamariBankDiskette(trId)) {
      await write(chunk);
    }
    stream.end();
    await once(stream, "finish");
  } catch (err) {
    stream.destroy();
    const raw = err instanceof Error ? err.message : String(err);
    throw new Error(
      `نوشتن دیسکت بانک روی مسیر ارمغان ناموفق بود (${uncPath}): ${raw}`,
    );
  }

  return { uncPath, bytes, ms: Date.now() - started };
}
