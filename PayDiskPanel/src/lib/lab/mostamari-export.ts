import { getReadPool, sql } from "@/lib/db/pool";
import {
  resolveMostamariPayTable,
  type ResolvePayTableOpts,
} from "@/lib/lab/calc-draft";
import { getActiveMostamariHoldKeySet } from "@/lib/lab/mostamari-pay-hold";
import {
  mostamariNotPaidColumnsPresent,
  sqlIsPayable,
} from "@/lib/lab/pay-not-paid";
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
  MOSTAMARI_EXPORT_NATION_SCOPES,
  MOSTAMARI_MOHEB_COLS,
  type MostamariExportFormat,
  type MostamariExportIbnScope,
  type MostamariExportNationScope,
} from "@/lib/mostamari/export-formats";
import { downloadNid, downloadSheba } from "@/lib/sayah/sheba-preprocess";
import {
  loadShebaDownloadFixes,
  type ShebaDownloadFix,
} from "@/lib/sayah/sheba-review-store";
import { gregorianToJalali } from "@/lib/shamsi";

/** Hold + Moheb-return predicates. Draft Moheb rows stay out of the diskette. */
async function payableAndClause(
  alias = "l",
  payTable = "",
): Promise<string> {
  // Read-only probe — never ALTER here (export must not set a stale "present" cache).
  const ok = await mostamariNotPaidColumnsPresent().catch(() => false);
  const hold = ok ? `AND ${sqlIsPayable(alias)}` : "";
  const { mohebReturnDraftFilter } = await import("@/lib/lab/moheb-return");
  const moheb = payTable
    ? await mohebReturnDraftFilter("mostamari", payTable, alias)
    : "";
  return `${hold} ${moheb}`.trim();
}

export type {
  MostamariExportFormat,
  MostamariExportIbnScope,
  MostamariExportNationScope,
};
export {
  MOSTAMARI_EXPORT_FORMATS,
  MOSTAMARI_EXPORT_IBN_SCOPES,
  MOSTAMARI_EXPORT_NATION_SCOPES,
  MOSTAMARI_MOHEB_COLS,
};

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
  if (NID_COLS.has(col) && s && (format === "csv" || format === "moheb-csv")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function mohebCell(s: string): string {
  if (s === "") return "";
  if (/[",\r\n]/.test(s) || /^\d/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/** شناسه ملی واحد مجری — optional env for Behzisti legal NID. */
function mohebExecutorNid(): string {
  return String(process.env.MOHEB_EXECUTOR_NID || "").trim();
}

function formatMohebBirth(v: unknown): string {
  let iso = "";
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    iso = v.toISOString().slice(0, 10);
  } else if (v != null) {
    const m = String(v).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) iso = `${m[1]}-${m[2]}-${m[3]}`;
  }
  if (!iso) return "";
  const [gy, gm, gd] = iso.split("-").map(Number);
  if (!gy || !gm || !gd) return iso;
  const { jy, jm, jd } = gregorianToJalali(gy, gm, gd);
  return `${jy}/${String(jm).padStart(2, "0")}/${String(jd).padStart(2, "0")}`;
}

function mohebReceiverNid(value: unknown): string {
  const nid = String(value ?? "").trim();
  return /^\d{1,9}$/.test(nid) ? nid.padStart(10, "0") : nid;
}

/** Apply saved preprocess/Sayah findings, then format-clean NID and sheba. */
function applyMostamariDownloadFix(
  row: Record<string, unknown>,
  fixes: Map<string, ShebaDownloadFix>,
) {
  const saved = fixes.get(String(row.PersonId ?? ""));
  const nid = saved?.nid || downloadNid(row.NIDSahebHesab, true);
  const savedSheba = saved?.sheba && /^IR\d{24}$/.test(saved.sheba) ? saved.sheba : "";
  row.NIDSahebHesab = nid || mohebReceiverNid(row.NIDSahebHesab);
  row.NIDMadadjo = downloadNid(row.NIDMadadjo, true) || row.NIDMadadjo;
  row.sheba = savedSheba || downloadSheba(row.sheba);
}

function mohebRowLine(row: Record<string, unknown>): string {
  const vals = [
    "", // شناسه واریز — filled by treasury/Moheb when known
    row.Money == null ? "" : String(row.Money),
    mohebExecutorNid(),
    "",
    formatMohebBirth(row.BirthDate),
    mohebReceiverNid(row.NIDSahebHesab),
    String(row.sheba ?? "").trim(),
  ];
  return vals.map(mohebCell).join(",");
}

function mohebHeaderLine(): string {
  return MOSTAMARI_MOHEB_COLS.map((c) => mohebCell(c)).join(",");
}

function rowLine(
  row: Record<string, unknown>,
  format: MostamariExportFormat,
): string {
  if (format === "moheb-csv") return mohebRowLine(row);
  const sep = format === "tsv" ? "\t" : ",";
  return COLS.map((c) => csvEscape(row[c], format, c)).join(sep);
}

function headerLine(format: MostamariExportFormat): string {
  if (format === "moheb-csv") return mohebHeaderLine();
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

function normalizeNationScope(
  scope?: string | null,
): MostamariExportNationScope {
  if (scope === "iranian" || scope === "non-iranian" || scope === "all") {
    return scope;
  }
  return "all";
}

function nationScopePred(scope: MostamariExportNationScope): string {
  if (scope === "iranian") {
    return `AND ISNULL(Person.IsIranian, 0) = 1`;
  }
  if (scope === "non-iranian") {
    return `AND ISNULL(Person.IsIranian, 0) = 0`;
  }
  return "";
}

function rowMatchesNation(
  row: Record<string, unknown>,
  scope: MostamariExportNationScope,
): boolean {
  if (scope === "all") return true;
  const ir = Number(row.IsIranian) === 1;
  return scope === "iranian" ? ir : !ir;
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

/** Optional row window for partitioned downloads (OFFSET/FETCH). */
export type MostamariExportWindow = {
  offset: number;
  limit: number | null;
  /** 1-based part index for filename */
  part?: number;
  /** Total parts for filename */
  parts?: number;
};

function normalizeExportWindow(
  win?: MostamariExportWindow | null,
): MostamariExportWindow {
  const offset = Math.max(0, Math.floor(Number(win?.offset) || 0));
  const rawLimit = win?.limit;
  const limit =
    rawLimit == null || rawLimit <= 0
      ? null
      : Math.min(5_000_000, Math.floor(rawLimit));
  const part = Math.max(0, Math.floor(Number(win?.part) || 0)) || undefined;
  const parts = Math.max(0, Math.floor(Number(win?.parts) || 0)) || undefined;
  return { offset, limit, part, parts };
}

function exportWindowSql(win: MostamariExportWindow): string {
  if (win.limit == null) return "";
  return `
    OFFSET @rowOffset ROWS
    FETCH NEXT @rowLimit ROWS ONLY`;
}

function bindExportWindow(
  req: { input: (...args: unknown[]) => unknown },
  win: MostamariExportWindow,
) {
  if (win.limit == null) return;
  req.input("rowOffset", sql.Int, win.offset);
  req.input("rowLimit", sql.Int, win.limit);
}

function exportSelectSql(
  payTable: string,
  ibnSrc: IbnSource,
  ibnScope: MostamariExportIbnScope,
  nationScope: MostamariExportNationScope,
  payablePred = "",
  win: MostamariExportWindow = { offset: 0, limit: null },
): string {
  const fromIbn = ibnTableSql(ibnSrc);
  const scopePred = ibnScopePred(ibnScope, ibnSrc);
  const nationPred = nationScopePred(nationScope);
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
      ${nationPred}
    ORDER BY l.Id
    ${exportWindowSql(win)}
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
  nationScope: MostamariExportNationScope,
  marhale: string,
  trId: number,
  ibnSrc: IbnSource,
  win: MostamariExportWindow = { offset: 0, limit: null },
): AsyncGenerator<string, void, unknown> {
  // Always read pool — write login (behqlik) can miss draft SELECTs → empty Excel.
  const pool = await getReadPool();

  const req = pool.request() as unknown as StreamRequest;
  if (typeof req.on !== "function") {
    throw new Error("NO_STREAM");
  }

  req.stream = true;
  req.timeout = 600_000;
  req.input("id", sql.Int, trId);
  req.input("marhale", sql.NVarChar(40), marhale || "");
  bindExportWindow(req, win);

  const queue: Record<string, unknown>[] = [];
  let queueHead = 0;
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
    if (
      queue.length - queueHead >= MAX_Q &&
      typeof req.pause === "function"
    ) {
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

  const payablePred = await payableAndClause("l", payTable);
  const fixes = await loadShebaDownloadFixes(trId, "mostamari");
  const sqlText = exportSelectSql(
    payTable,
    ibnSrc,
    ibnScope,
    nationScope,
    payablePred,
    win,
  );
  const queryDone = req.query(sqlText).catch((e: unknown) => {
    failure = e instanceof Error ? e : new Error(String(e));
    finished = true;
    wake();
  });

  if (format === "csv" || format === "csv-excel" || format === "moheb-csv") {
    yield "\uFEFF";
  }
  yield `${headerLine(format)}\r\n`;

  let buf: string[] = [];
  for (;;) {
    while (queueHead === queue.length && !finished) {
      await new Promise<void>((r) => {
        waiting = r;
      });
    }
    // Fail only before/during rows — not after a full successful drain
    // (mssql stream often surfaces a late reject after 'done').
    if (failure && !dataRows && queueHead === queue.length) throw failure;
    if (queueHead === queue.length && finished) break;

    const row = queue[queueHead++]!;
    applyMostamariDownloadFix(row, fixes);
    if (queueHead >= 4_096) {
      queue.splice(0, queueHead);
      queueHead = 0;
    }
    dataRows += 1;
    if (
      queue.length - queueHead < MAX_Q / 4 &&
      typeof req.resume === "function"
    ) {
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
  nationScope: MostamariExportNationScope,
  marhale: string,
  trId: number,
  ibnSrc: IbnSource,
  win: MostamariExportWindow = { offset: 0, limit: null },
): AsyncGenerator<string, void, unknown> {
  const pool = await getReadPool();

  let afterId = 0;
  let first = true;
  let ibn = ibnSrc;
  let emitted = 0;
  const payablePred = await payableAndClause("l", payTable);
  const nationPred = nationScopePred(nationScope);
  const fixes = await loadShebaDownloadFixes(trId, "mostamari");
  const windowed = win.limit != null;

  const runBatch = async (
    src: IbnSource,
    cursor: number,
    pageSize: number,
    rowOffset: number | null,
  ) => {
    const req = pool.request();
    req.timeout = 180_000;
    req.input("id", sql.Int, trId);
    req.input("afterId", sql.BigInt, cursor);
    req.input("pageSize", sql.Int, pageSize);
    req.input("marhale", sql.NVarChar(40), marhale || "");
    if (rowOffset != null) {
      req.input("rowOffset", sql.Int, rowOffset);
      req.input("rowLimit", sql.Int, pageSize);
    }
    const fromIbn = ibnTableSql(src);
    const scopePred = ibnScopePred(ibnScope, src);
    const paging =
      rowOffset != null
        ? `ORDER BY l.Id
      OFFSET @rowOffset ROWS FETCH NEXT @rowLimit ROWS ONLY`
        : `AND l.Id > @afterId
      ORDER BY l.Id`;
    return req.query(`
      SELECT ${rowOffset != null ? "" : "TOP (@pageSize)"}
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
        ${payablePred}
        ${scopePred}
        ${nationPred}
        ${paging}
    `);
  };

  for (;;) {
    const pageSize =
      windowed && win.limit != null
        ? Math.min(BATCH, Math.max(0, win.limit - emitted))
        : BATCH;
    if (windowed && pageSize <= 0) break;
    const rowOffset = windowed
      ? win.offset + emitted
      : null;
    let rs;
    try {
      rs = await runBatch(ibn, afterId, pageSize, rowOffset);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (
        ibn === "calc" &&
        /Invalid column name ['"]?(IBN|ShebaNumber)['"]?/i.test(msg)
      ) {
        ibn = "ibn";
        rs = await runBatch(ibn, afterId, pageSize, rowOffset);
      } else {
        throw err;
      }
    }
    const rows = rs.recordset as Record<string, unknown>[];
    if (!rows.length) break;
    if (first) {
      if (format === "csv" || format === "csv-excel" || format === "moheb-csv") {
        yield "\uFEFF";
      }
      yield `${headerLine(format)}\r\n`;
      first = false;
    }
    let chunk = "";
    for (const row of rows) {
      applyMostamariDownloadFix(row, fixes);
      chunk += `${rowLine(row, format)}\r\n`;
    }
    yield chunk;
    emitted += rows.length;
    afterId = Number(rows[rows.length - 1]!._rowId);
    if (!Number.isFinite(afterId) || rows.length < pageSize) break;
    if (windowed && win.limit != null && emitted >= win.limit) break;
  }
}

/**
 * Fast COUNT for size estimates (pay table only when scope=all;
 * with/without-ibn still joins Calculate — expect slower).
 */
export async function listMostamariMohebPartitionKeys(
  trId: number,
  ibnScope: MostamariExportIbnScope = "all",
  nationScope: MostamariExportNationScope = "all",
  tableOpts?: ResolvePayTableOpts,
): Promise<Array<{ key: string; sheba: string }>> {
  if (!Number.isFinite(trId) || trId <= 0) return [];
  const payTable = await resolveMostamariPayTable(trId, tableOpts);
  const payablePred = await payableAndClause("l", payTable);
  const scope = normalizeIbnScope(ibnScope);
  const nation = normalizeNationScope(nationScope);
  const nationPred = nationScopePred(nation);
  const ibn = await resolveIbnSourceForExport();
  const fromIbn = ibnTableSql(ibn);
  const scopePred = ibnScopePred(scope, ibn);
  const fixes = await loadShebaDownloadFixes(trId, "mostamari");
  const pool = await getReadPool();
  const req = pool.request();
  req.timeout = 180_000;
  req.input("id", sql.Int, trId);
  const rs = await req.query(`
    SELECT l.Id AS PayRowId, l.PersonId AS PersonId, ${ibnShebaExpr(ibn)} AS sheba
    FROM ${payTable} AS l WITH (NOLOCK)
    INNER JOIN dbo.Person WITH (NOLOCK) ON l.PersonId = Person.ID
    LEFT JOIN ${fromIbn} AS i WITH (NOLOCK) ON i.AccountNumber = l.AccountNumber
    WHERE l.TransactionId = @id
      ${payablePred}
      ${scopePred}
      ${nationPred}
    ORDER BY l.Id
  `);
  return (rs.recordset as Array<Record<string, unknown>>).map((row) => {
    const saved = fixes.get(String(row.PersonId ?? ""));
    const savedSheba = saved?.sheba && /^IR\d{24}$/.test(saved.sheba) ? saved.sheba : "";
    return {
      key: String(row.PayRowId ?? ""),
      sheba: savedSheba || downloadSheba(row.sheba),
    };
  }).filter((row) => row.key);
}

export async function buildMostamariMohebCsvForIds(
  trId: number,
  ids: string[],
  ibnScope: MostamariExportIbnScope = "all",
  nationScope: MostamariExportNationScope = "all",
  tableOpts?: ResolvePayTableOpts,
): Promise<string> {
  const wanted = ids.map((id) => Math.floor(Number(id))).filter((id) => id > 0);
  const lines = [mohebHeaderLine()];
  if (!wanted.length) return `${lines.join("\r\n")}\r\n`;
  const payTable = await resolveMostamariPayTable(trId, tableOpts);
  const payablePred = await payableAndClause("l", payTable);
  const ibn = await resolveIbnSourceForExport();
  const fromIbn = ibnTableSql(ibn);
  const fixes = await loadShebaDownloadFixes(trId, "mostamari");
  const pool = await getReadPool();
  const byId = new Map<number, Record<string, unknown>>();
  for (let i = 0; i < wanted.length; i += 400) {
    const chunk = wanted.slice(i, i + 400);
    const req = pool.request();
    req.timeout = 180_000;
    req.input("id", sql.Int, trId);
    const rs = await req.query(`
      SELECT
        l.Id AS _rowId,
        l.PersonId AS PersonId,
        Person.NID AS NIDMadadjo,
        Person.BirthDate AS BirthDate,
        Person.IsIranian AS IsIranian,
        ${ibnShebaExpr(ibn)} AS sheba,
        COALESCE(NULLIF(LTRIM(RTRIM(cp.ReceiverNID)), N''), CAST(Person.NID AS nvarchar(30))) AS NIDSahebHesab,
        l.Money AS Money
      FROM ${payTable} AS l WITH (NOLOCK)
      INNER JOIN dbo.Person WITH (NOLOCK) ON l.PersonId = Person.ID
      LEFT JOIN ${fromIbn} AS i WITH (NOLOCK) ON i.AccountNumber = l.AccountNumber
      OUTER APPLY (
        SELECT TOP (1) cpx.ReceiverNID
        FROM dbo.ContinusPayment AS cpx WITH (NOLOCK)
        WHERE cpx.PersonId = l.PersonId
          AND cpx.ContinusPaymentSupplyLocationId = l.SupplyLocationId
      ) AS cp
      WHERE l.TransactionId = @id
        AND l.Id IN (${chunk.join(",")})
        ${payablePred}
    `);
    for (const row of rs.recordset as Array<Record<string, unknown>>) {
      applyMostamariDownloadFix(row, fixes);
      byId.set(Number(row._rowId) || 0, row);
    }
  }
  for (const id of wanted) {
    const row = byId.get(id);
    if (row) lines.push(mohebRowLine(row));
  }
  return `${lines.join("\r\n")}\r\n`;
}

export async function countMostamariExportRows(
  trId: number,
  ibnScope: MostamariExportIbnScope = "all",
  nationScope: MostamariExportNationScope = "all",
  tableOpts?: ResolvePayTableOpts,
): Promise<number> {
  if (!Number.isFinite(trId) || trId <= 0) return 0;
  const payTable = await resolveMostamariPayTable(trId, tableOpts);
  const payablePred = await payableAndClause("l", payTable);
  const pool = await getReadPool();
  const req = pool.request();
  req.timeout = 60_000;
  req.input("id", sql.Int, trId);
  const scope = normalizeIbnScope(ibnScope);
  const nation = normalizeNationScope(nationScope);
  const nationPred = nationScopePred(nation);
  const needsPerson = nation !== "all";

  if (scope === "all" && !needsPerson) {
    const rs = await req.query(`
      SELECT COUNT_BIG(*) AS cnt
      FROM ${payTable} AS l WITH (NOLOCK)
      WHERE l.TransactionId = @id
        ${payablePred}
    `);
    return Number(rs.recordset[0]?.cnt || 0);
  }

  if (scope === "all" && needsPerson) {
    const rs = await req.query(`
      SELECT COUNT_BIG(*) AS cnt
      FROM ${payTable} AS l WITH (NOLOCK)
      INNER JOIN dbo.Person WITH (NOLOCK) ON l.PersonId = Person.ID
      WHERE l.TransactionId = @id
        ${payablePred}
        ${nationPred}
    `);
    return Number(rs.recordset[0]?.cnt || 0);
  }

  const ibn = await resolveIbnSourceForExport();
  const fromIbn = ibnTableSql(ibn);
  const scopePred = ibnScopePred(scope, ibn);
  const rs = await req.query(`
    SELECT COUNT_BIG(*) AS cnt
    FROM ${payTable} AS l WITH (NOLOCK)
    ${needsPerson ? "INNER JOIN dbo.Person WITH (NOLOCK) ON l.PersonId = Person.ID" : ""}
    LEFT JOIN ${fromIbn} AS i WITH (NOLOCK)
      ON i.AccountNumber = l.AccountNumber
    WHERE l.TransactionId = @id
      ${payablePred}
      ${scopePred}
      ${nationPred}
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
    format === "tsv"
      ? 210
      : format === "moheb-csv"
        ? 70
        : format === "moheb-xlsx"
          ? 100
        : format === "csv-excel"
          ? 300
          : 250;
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
  nationScope: MostamariExportNationScope = "all",
  window?: MostamariExportWindow | null,
  tableOpts?: ResolvePayTableOpts,
): AsyncGenerator<string, void, unknown> {
  if (!Number.isFinite(trId) || trId <= 0) {
    throw new Error("TransactionId نامعتبر");
  }
  // Exclude IsNotPaid=1 when column exists (skipped if HQ DDL/replication blocks ALTER).
  const scope = normalizeIbnScope(ibnScope);
  const nation = normalizeNationScope(nationScope);
  const win = normalizeExportWindow(window);
  const marhale = await marhaleForMostamariTrId(trId);
  const payTable = await resolveMostamariPayTable(trId, tableOpts);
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
        nation,
        marhale,
        trId,
        ibn,
        win,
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
        nation,
        marhale,
        trId,
        ibnFallback,
        win,
      );
      return;
    }
  }

  if (format === "csv" || format === "csv-excel" || format === "moheb-csv") {
    yield "\uFEFF";
  }
  yield `${headerLine(format)}\r\n`;
  const excludeHoldKeys = await getActiveMostamariHoldKeySet(trId).catch(
    () => new Set<string>(),
  );
  const fixes = await loadShebaDownloadFixes(trId, "mostamari");
  let offset = win.offset;
  let emitted = 0;
  const hardLimit = win.limit;
  for (;;) {
    const fetchN =
      hardLimit != null
        ? Math.min(BATCH, Math.max(0, hardLimit - emitted))
        : BATCH;
    if (fetchN <= 0) break;
    const { rows } = await queryMostamariOpsPayListPage({
      trId,
      offset,
      fetchN,
      marhale,
      ibnScope: scope,
      excludeHoldKeys,
    });
    if (!rows.length) break;
    let chunk = "";
    for (const row of rows) {
      if (!rowMatchesNation(row, nation)) continue;
      applyMostamariDownloadFix(row, fixes);
      chunk += `${rowLine(row, format)}\r\n`;
      emitted += 1;
      if (hardLimit != null && emitted >= hardLimit) break;
    }
    yield chunk;
    if (hardLimit != null && emitted >= hardLimit) break;
    if (rows.length < fetchN) break;
    offset += rows.length;
  }
}

export function mostamariExportFilename(
  trId: number,
  format: MostamariExportFormat,
  ibnScope: MostamariExportIbnScope = "all",
  nationScope: MostamariExportNationScope = "all",
  window?: MostamariExportWindow | null,
) {
  const meta = MOSTAMARI_EXPORT_FORMATS.find((f) => f.id === format);
  const scopeMeta = MOSTAMARI_EXPORT_IBN_SCOPES.find((s) => s.id === ibnScope);
  const nationMeta = MOSTAMARI_EXPORT_NATION_SCOPES.find(
    (s) => s.id === nationScope,
  );
  const win = normalizeExportWindow(window);
  const ext = meta?.ext || "csv";
  const suffix = scopeMeta?.fileSuffix || "all";
  const nationSuffix =
    nationScope === "all" ? "" : `-${nationMeta?.fileSuffix || nationScope}`;
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const prefix =
    format === "moheb-csv" || format === "moheb-xlsx"
      ? "mostamari-moheb"
      : format === "person-report"
        ? "mostamari-person-report"
        : "mostamari-paylist";
  const partSuffix =
    win.part && win.parts && win.parts > 1
      ? `-par${String(win.part).padStart(2, "0")}`
      : "";
  return `${prefix}-${trId}-${suffix}${nationSuffix}-${stamp}${partSuffix}.${ext}`;
}

export function parseMostamariExportWindow(
  searchParams: URLSearchParams,
): MostamariExportWindow {
  const partSize = Math.max(0, Math.floor(Number(searchParams.get("partSize") || 0)));
  const part = Math.max(0, Math.floor(Number(searchParams.get("part") || 0)));
  const parts = Math.max(0, Math.floor(Number(searchParams.get("parts") || 0)));
  if (partSize > 0 && part >= 1) {
    return normalizeExportWindow({
      offset: (part - 1) * partSize,
      limit: partSize,
      part,
      parts: parts > 0 ? parts : undefined,
    });
  }
  const offset = Math.max(0, Math.floor(Number(searchParams.get("offset") || 0)));
  const limitRaw = searchParams.get("limit");
  const limit =
    limitRaw == null || limitRaw === ""
      ? null
      : Math.max(0, Math.floor(Number(limitRaw) || 0));
  return normalizeExportWindow({
    offset,
    limit: limit && limit > 0 ? limit : null,
    part: part || undefined,
    parts: parts || undefined,
  });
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

export function parseMostamariExportNationScope(
  raw: string | null | undefined,
): MostamariExportNationScope {
  return normalizeNationScope((raw || "").toLowerCase());
}
