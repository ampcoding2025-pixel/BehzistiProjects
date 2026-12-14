import { getReadPool, getWritePool, sql, targetAllowsWrites } from "@/lib/db/pool";
import { resolveMostamariPayTable } from "@/lib/lab/calc-draft";
import { getActiveMostamariHoldKeySet } from "@/lib/lab/mostamari-pay-hold";
import {
  ensureMostamariNotPaidColumns,
  mostamariNotPaidColumnsPresent,
  sqlIsPayable,
} from "@/lib/lab/pay-not-paid";

/** `AND ISNULL(alias.IsNotPaid,0)=0` only when the column exists on HQ. */
async function payableAndClause(alias = "l"): Promise<string> {
  await ensureMostamariNotPaidColumns().catch(() => undefined);
  const ok = await mostamariNotPaidColumnsPresent().catch(() => false);
  return ok ? `AND ${sqlIsPayable(alias)}` : "";
}
import {
  marhaleForMostamariTrId,
  queryMostamariOpsPayListPage,
} from "@/lib/lab/mostamari-ops-list";
import {
  MOSTAMARI_OPS_LIST_COLS,
  type MostamariOpsListCol,
} from "@/lib/mostamari/ops-list-cols";
import {
  MOSTAMARI_EXPORT_FORMATS,
  MOSTAMARI_EXPORT_IBN_SCOPES,
  type MostamariExportFormat,
  type MostamariExportIbnScope,
} from "@/lib/mostamari/export-formats";

export type { MostamariExportFormat, MostamariExportIbnScope };
export { MOSTAMARI_EXPORT_FORMATS, MOSTAMARI_EXPORT_IBN_SCOPES };

/** @deprecated alias — ops list columns are the export headers now. */
export const MOSTAMARI_ARMAGHAN_LIST_COLS = MOSTAMARI_OPS_LIST_COLS;

const COLS = MOSTAMARI_OPS_LIST_COLS;
type Col = MostamariOpsListCol;
const NID_COLS: ReadonlySet<Col> = new Set(["NIDMadadjo", "NIDSahebHesab"]);

/** Yield ~this many data lines per chunk (keeps first byte early). */
const YIELD_EVERY = 2_000;
/** Fallback keyset page if driver streaming is unavailable. */
const BATCH = 20_000;

function csvEscape(v: unknown, format: MostamariExportFormat, col: Col): string {
  let s = v == null ? "" : String(v);
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    s = v.toISOString().slice(0, 10);
  }
  if (NID_COLS.has(col) && s && format === "csv-excel") {
    const inner = s.replace(/"/g, '""');
    return `"=""${inner}"""`;
  }
  if (format === "tsv") {
    return s.replace(/\t/g, " ").replace(/\r?\n/g, " ");
  }
  if (NID_COLS.has(col) && s && format === "csv") {
    return `"${s.replace(/"/g, '""')}"`;
  }
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function rowLine(
  row: Record<string, unknown>,
  format: MostamariExportFormat,
): string {
  const sep = format === "tsv" ? "\t" : ",";
  return COLS.map((c) => csvEscape(row[c], format, c)).join(sep);
}

function headerLine(format: MostamariExportFormat): string {
  const sep = format === "tsv" ? "\t" : ",";
  return COLS.map((c) => (format === "tsv" ? c : csvEscape(c, format, c))).join(
    sep,
  );
}

function normalizeIbnScope(scope?: string | null): MostamariExportIbnScope {
  if (scope === "with-ibn" || scope === "without-ibn" || scope === "all") {
    return scope;
  }
  return "all";
}

type IbnSource = "calc" | "ibn";

function ibnTableSql(ibn: IbnSource) {
  return ibn === "calc"
    ? "dbo.IBN_AccountNumber_Calculate"
    : "dbo.IBN_AccountNumber";
}

function ibnShebaExpr(ibn: IbnSource) {
  return ibn === "calc"
    ? `LTRIM(RTRIM(i.ShebaNumber))`
    : `LTRIM(RTRIM(i.IBN))`;
}

function ibnScopePred(scope: MostamariExportIbnScope, ibn: IbnSource): string {
  const col = ibn === "calc" ? "i.ShebaNumber" : "i.IBN";
  if (scope === "with-ibn") {
    return `AND ${col} IS NOT NULL AND LTRIM(RTRIM(${col})) <> N'' AND LOWER(LTRIM(RTRIM(${col}))) <> N'null'`;
  }
  if (scope === "without-ibn") {
    return `AND (${col} IS NULL OR LTRIM(RTRIM(${col})) = N'' OR LOWER(LTRIM(RTRIM(${col}))) = N'null')`;
  }
  return "";
}

async function resolveIbnSourceForExport(): Promise<IbnSource> {
  const pool = await getReadPool();
  try {
    const rs = await pool.request().query(`
      SELECT CASE
        WHEN OBJECT_ID(N'dbo.IBN_AccountNumber_Calculate', N'U') IS NOT NULL
         AND (
           COL_LENGTH(N'dbo.IBN_AccountNumber_Calculate', N'ShebaNumber') IS NOT NULL
           OR COL_LENGTH(N'dbo.IBN_AccountNumber_Calculate', N'IBN') IS NOT NULL
         )
        THEN 1 ELSE 0 END AS ok
    `);
    return Number(rs.recordset[0]?.ok) === 1 ? "calc" : "ibn";
  } catch {
    return "ibn";
  }
}

function exportSelectSql(
  payTable: string,
  ibnSrc: IbnSource,
  ibnScope: MostamariExportIbnScope,
  payablePred = "",
): string {
  const fromIbn = ibnTableSql(ibnSrc);
  const scopePred = ibnScopePred(ibnScope, ibnSrc);
  const ibnPick =
    ibnSrc === "calc"
      ? `ix.ShebaNumber AS ShebaNumber, ix.AccountNumber AS AccountNumber`
      : `ix.IBN AS IBN, ix.AccountNumber AS AccountNumber`;

  // OUTER APPLY TOP 1 — never multiply pay rows when ContinusPayment / IBN have dups.
  return `
    SELECT
      Person.NID AS NIDMadadjo,
      Person.BirthDate AS BirthDate,
      Person.FirstName AS FirstName,
      Person.LastName AS LastName,
      Person.IsIranian AS IsIranian,
      N'رفاه کارگران' AS Bank,
      Province.ProvinceTitle AS ProvinceTitle,
      City.CityTitle AS CityTitle,
      Center.CenterTitle AS CenterTitle,
      l.AccountNumber AS AccountNumber,
      ${ibnShebaExpr(ibnSrc)} AS sheba,
      COALESCE(NULLIF(LTRIM(RTRIM(cp.ReceiverNID)), N''), CAST(Person.NID AS nvarchar(30))) AS NIDSahebHesab,
      l.Money AS Money,
      @marhale AS Marhale,
      Person.Cellphone AS mobile,
      l.SupplyLocationId AS madadjotype,
      l.FamilyCount AS khanevar_dim,
      l.PersonId AS PersonId
    FROM ${payTable} AS l WITH (NOLOCK)
    INNER JOIN dbo.Person WITH (NOLOCK) ON l.PersonId = Person.ID
    INNER JOIN dbo.Center WITH (NOLOCK) ON l.CenterRegistrarId = Center.CenterId
    INNER JOIN dbo.City WITH (NOLOCK) ON Center.CityID = City.CityId
    INNER JOIN dbo.Province WITH (NOLOCK) ON City.ProvinceId = Province.ProvinceId
    OUTER APPLY (
      SELECT TOP (1) cpx.ReceiverNID
      FROM dbo.ContinusPayment AS cpx WITH (NOLOCK)
      WHERE cpx.PersonId = l.PersonId
        AND cpx.ContinusPaymentSupplyLocationId = l.SupplyLocationId
    ) AS cp
    OUTER APPLY (
      SELECT TOP (1) ${ibnPick}
      FROM ${fromIbn} AS ix WITH (NOLOCK)
      WHERE ix.AccountNumber = l.AccountNumber
    ) AS i
    WHERE l.TransactionId = @id
      ${payablePred}
      ${scopePred}
    ORDER BY l.Id
  `;
}

type StreamRequest = {
  timeout?: number;
  stream?: boolean;
  input: (...args: unknown[]) => StreamRequest;
  query: (q: string) => Promise<unknown>;
  pause?: () => void;
  resume?: () => void;
  on: (event: string, cb: (...args: unknown[]) => void) => void;
};

/**
 * One forward SQL scan with driver streaming (no OFFSET round-trips).
 * Falls back to null when the pool Request cannot stream.
 */
async function* iterateSqlStream(
  payTable: string,
  format: MostamariExportFormat,
  ibnScope: MostamariExportIbnScope,
  marhale: string,
  trId: number,
  ibnSrc: IbnSource,
): AsyncGenerator<string, void, unknown> {
  const pool =
    targetAllowsWrites() && payTable.includes("_Draft")
      ? await getWritePool()
      : await getReadPool();

  const req = pool.request() as unknown as StreamRequest;
  if (typeof req.on !== "function") {
    throw new Error("NO_STREAM");
  }

  req.stream = true;
  req.timeout = 600_000;
  req.input("id", sql.Int, trId);
  req.input("marhale", sql.NVarChar(40), marhale || "");

  const queue: Record<string, unknown>[] = [];
  const MAX_Q = 8_000;
  let waiting: (() => void) | null = null;
  let finished = false;
  let failure: Error | null = null;
  let dataRows = 0;

  const wake = () => {
    if (waiting) {
      const w = waiting;
      waiting = null;
      w();
    }
  };

  req.on("row", (row) => {
    queue.push(row as Record<string, unknown>);
    if (queue.length >= MAX_Q && typeof req.pause === "function") {
      req.pause();
    }
    wake();
  });
  req.on("error", (e) => {
    failure = e instanceof Error ? e : new Error(String(e));
    finished = true;
    wake();
  });
  req.on("done", () => {
    finished = true;
    wake();
  });

  const payablePred = await payableAndClause("l");
  const sqlText = exportSelectSql(payTable, ibnSrc, ibnScope, payablePred);
  const queryDone = req.query(sqlText).catch((e: unknown) => {
    failure = e instanceof Error ? e : new Error(String(e));
    finished = true;
    wake();
  });

  if (format === "csv" || format === "csv-excel") {
    yield "\uFEFF";
  }
  yield `${headerLine(format)}\r\n`;

  let buf: string[] = [];
  for (;;) {
    while (!queue.length && !finished) {
      await new Promise<void>((r) => {
        waiting = r;
      });
    }
    // Fail only before/during rows — not after a full successful drain
    // (mssql stream often surfaces a late reject after 'done').
    if (failure && !dataRows && !queue.length) throw failure;
    if (!queue.length && finished) break;

    const row = queue.shift()!;
    dataRows += 1;
    if (queue.length < MAX_Q / 4 && typeof req.resume === "function") {
      req.resume();
    }
    buf.push(`${rowLine(row, format)}\r\n`);
    if (buf.length >= YIELD_EVERY) {
      yield buf.join("");
      buf = [];
    }
  }
  if (buf.length) yield buf.join("");
  try {
    await queryDone;
  } catch {
    /* late stream settle errors ignored when rows already emitted */
  }
  if (failure && dataRows === 0) throw failure;
}

/** Keyset fallback when streaming is unavailable. */
async function* iterateKeysetFallback(
  payTable: string,
  format: MostamariExportFormat,
  ibnScope: MostamariExportIbnScope,
  marhale: string,
  trId: number,
  ibnSrc: IbnSource,
): AsyncGenerator<string, void, unknown> {
  const pool =
    targetAllowsWrites() && payTable.includes("_Draft")
      ? await getWritePool()
      : await getReadPool();

  let afterId = 0;
  let first = true;
  let ibn = ibnSrc;
  const payablePred = await payableAndClause("l");

  const runBatch = async (src: IbnSource, cursor: number) => {
    const req = pool.request();
    req.timeout = 180_000;
    req.input("id", sql.Int, trId);
    req.input("afterId", sql.BigInt, cursor);
    req.input("pageSize", sql.Int, BATCH);
    req.input("marhale", sql.NVarChar(40), marhale || "");
    const fromIbn = ibnTableSql(src);
    const scopePred = ibnScopePred(ibnScope, src);
    return req.query(`
      SELECT TOP (@pageSize)
        Person.NID AS NIDMadadjo,
        Person.BirthDate AS BirthDate,
        Person.FirstName AS FirstName,
        Person.LastName AS LastName,
        Person.IsIranian AS IsIranian,
        N'رفاه کارگران' AS Bank,
        Province.ProvinceTitle AS ProvinceTitle,
        City.CityTitle AS CityTitle,
        Center.CenterTitle AS CenterTitle,
        l.AccountNumber AS AccountNumber,
        ${ibnShebaExpr(src)} AS sheba,
        COALESCE(NULLIF(LTRIM(RTRIM(cp.ReceiverNID)), N''), CAST(Person.NID AS nvarchar(30))) AS NIDSahebHesab,
        l.Money AS Money,
        @marhale AS Marhale,
        Person.Cellphone AS mobile,
        l.SupplyLocationId AS madadjotype,
        l.FamilyCount AS khanevar_dim,
        l.PersonId AS PersonId,
        l.Id AS _rowId
      FROM ${payTable} AS l WITH (NOLOCK)
      INNER JOIN dbo.Person WITH (NOLOCK) ON l.PersonId = Person.ID
      INNER JOIN dbo.Center WITH (NOLOCK) ON l.CenterRegistrarId = Center.CenterId
      INNER JOIN dbo.City WITH (NOLOCK) ON Center.CityID = City.CityId
      INNER JOIN dbo.Province WITH (NOLOCK) ON City.ProvinceId = Province.ProvinceId
      OUTER APPLY (
        SELECT TOP (1) cpx.ReceiverNID
        FROM dbo.ContinusPayment AS cpx WITH (NOLOCK)
        WHERE cpx.PersonId = l.PersonId
          AND cpx.ContinusPaymentSupplyLocationId = l.SupplyLocationId
      ) AS cp
      OUTER APPLY (
        SELECT TOP (1)
          ${
            src === "calc"
              ? "ix.ShebaNumber AS ShebaNumber, ix.AccountNumber AS AccountNumber"
              : "ix.IBN AS IBN, ix.AccountNumber AS AccountNumber"
          }
        FROM ${fromIbn} AS ix WITH (NOLOCK)
        WHERE ix.AccountNumber = l.AccountNumber
      ) AS i
      WHERE l.TransactionId = @id
        AND l.Id > @afterId
        ${payablePred}
        ${scopePred}
      ORDER BY l.Id
    `);
  };

  for (;;) {
    let rs;
    try {
      rs = await runBatch(ibn, afterId);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (
        ibn === "calc" &&
        /Invalid column name ['"]?(IBN|ShebaNumber)['"]?/i.test(msg)
      ) {
        ibn = "ibn";
        rs = await runBatch(ibn, afterId);
      } else {
        throw err;
      }
    }
    const rows = rs.recordset as Record<string, unknown>[];
    if (!rows.length) break;
    if (first) {
      if (format === "csv" || format === "csv-excel") yield "\uFEFF";
      yield `${headerLine(format)}\r\n`;
      first = false;
    }
    let chunk = "";
    for (const row of rows) chunk += `${rowLine(row, format)}\r\n`;
    yield chunk;
    afterId = Number(rows[rows.length - 1]!._rowId);
    if (!Number.isFinite(afterId) || rows.length < BATCH) break;
  }
}

/**
 * Fast COUNT for size estimates (pay table only when scope=all;
 * with/without-ibn still joins Calculate — expect slower).
 */
export async function countMostamariExportRows(
  trId: number,
  ibnScope: MostamariExportIbnScope = "all",
): Promise<number> {
  if (!Number.isFinite(trId) || trId <= 0) return 0;
  const payTable = await resolveMostamariPayTable(trId);
  const payablePred = await payableAndClause("l");
  const pool = await getReadPool();
  const req = pool.request();
  req.timeout = 60_000;
  req.input("id", sql.Int, trId);
  const scope = normalizeIbnScope(ibnScope);

  if (scope === "all") {
    const rs = await req.query(`
      SELECT COUNT_BIG(*) AS cnt
      FROM ${payTable} AS l WITH (NOLOCK)
      WHERE l.TransactionId = @id
        ${payablePred}
    `);
    return Number(rs.recordset[0]?.cnt || 0);
  }

  const ibn = await resolveIbnSourceForExport();
  const fromIbn = ibnTableSql(ibn);
  const scopePred = ibnScopePred(scope, ibn);
  const rs = await req.query(`
    SELECT COUNT_BIG(*) AS cnt
    FROM ${payTable} AS l WITH (NOLOCK)
    LEFT JOIN ${fromIbn} AS i WITH (NOLOCK)
      ON i.AccountNumber = l.AccountNumber
    WHERE l.TransactionId = @id
      ${payablePred}
      ${scopePred}
  `);
  return Number(rs.recordset[0]?.cnt || 0);
}

/** Rough on-disk size for full-column export (bytes). */
export function estimateMostamariExportBytes(
  rows: number,
  format: MostamariExportFormat,
): number {
  const n = Math.max(0, Math.floor(rows) || 0);
  const per =
    format === "tsv" ? 210 : format === "csv-excel" ? 300 : 250;
  return n * per + 200;
}

export function formatExportSizeFa(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(0)} KB`;
  }
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

/**
 * Async generator: streams full ops-column pay list.
 * Prefers one-pass SQL streaming for speed.
 */
export async function* iterateMostamariPayListExport(
  trId: number,
  format: MostamariExportFormat,
  ibnScope: MostamariExportIbnScope = "all",
): AsyncGenerator<string, void, unknown> {
  if (!Number.isFinite(trId) || trId <= 0) {
    throw new Error("TransactionId نامعتبر");
  }
  // Exclude IsNotPaid=1 when column exists (skipped if HQ DDL/replication blocks ALTER).
  const scope = normalizeIbnScope(ibnScope);
  const marhale = await marhaleForMostamariTrId(trId);
  const payTable = await resolveMostamariPayTable(trId);
  const ibn = await resolveIbnSourceForExport();

  if (
    payTable === "dbo.PayedContinusPayment" ||
    payTable === "dbo.PayedContinusPayment_Draft"
  ) {
    let streamedAny = false;
    try {
      for await (const chunk of iterateSqlStream(
        payTable,
        format,
        scope,
        marhale,
        trId,
        ibn,
      )) {
        streamedAny = true;
        yield chunk;
      }
      return;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      // Never re-export after stream already sent rows — that duplicated CSV (~2×).
      if (streamedAny) throw err;
      const ibnFallback =
        /Invalid column name ['"]?(IBN|ShebaNumber)['"]?/i.test(msg)
          ? ("ibn" as const)
          : ibn;
      yield* iterateKeysetFallback(
        payTable,
        format,
        scope,
        marhale,
        trId,
        ibnFallback,
      );
      return;
    }
  }

  if (format === "csv" || format === "csv-excel") yield "\uFEFF";
  yield `${headerLine(format)}\r\n`;
  const excludeHoldKeys = await getActiveMostamariHoldKeySet(trId).catch(
    () => new Set<string>(),
  );
  let offset = 0;
  for (;;) {
    const { rows } = await queryMostamariOpsPayListPage({
      trId,
      offset,
      fetchN: BATCH,
      marhale,
      ibnScope: scope,
      excludeHoldKeys,
    });
    if (!rows.length) break;
    let chunk = "";
    for (const row of rows) chunk += `${rowLine(row, format)}\r\n`;
    yield chunk;
    if (rows.length < BATCH) break;
    offset += BATCH;
  }
}

export function mostamariExportFilename(
  trId: number,
  format: MostamariExportFormat,
  ibnScope: MostamariExportIbnScope = "all",
) {
  const meta = MOSTAMARI_EXPORT_FORMATS.find((f) => f.id === format);
  const scopeMeta = MOSTAMARI_EXPORT_IBN_SCOPES.find((s) => s.id === ibnScope);
  const ext = meta?.ext || "csv";
  const suffix = scopeMeta?.fileSuffix || "all";
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  return `mostamari-paylist-${trId}-${suffix}-${stamp}.${ext}`;
}

export function mostamariExportMime(format: MostamariExportFormat) {
  return (
    MOSTAMARI_EXPORT_FORMATS.find((f) => f.id === format)?.mime ||
    "text/csv; charset=utf-8"
  );
}

export function parseMostamariExportIbnScope(
  raw: string | null | undefined,
): MostamariExportIbnScope {
  return normalizeIbnScope((raw || "").toLowerCase());
}
