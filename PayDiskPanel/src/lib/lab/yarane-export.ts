import { createWriteStream } from "fs";
import { once } from "events";
import path from "path";
import { getReadPool, sql } from "@/lib/db/pool";
import { MOSTAMARI_MOHEB_COLS } from "@/lib/mostamari/export-formats";
import {
  downloadNid,
  downloadSheba,
} from "@/lib/sayah/sheba-preprocess";
import { loadShebaDownloadFixes } from "@/lib/sayah/sheba-review-store";
import { gregorianToJalali } from "@/lib/shamsi";
import {
  YARANE_EXPORT_FORMATS,
  YARANE_EXPORT_IBN_SCOPES,
  YARANE_EXPORT_NATION_SCOPES,
  type YaraneExportFormat,
  type YaraneExportIbnScope,
  type YaraneExportNationScope,
} from "@/lib/yarane/export-formats";

export type { YaraneExportFormat, YaraneExportIbnScope, YaraneExportNationScope };
export {
  YARANE_EXPORT_FORMATS,
  YARANE_EXPORT_IBN_SCOPES,
  YARANE_EXPORT_NATION_SCOPES,
};

/** Armaghan ListExporMarakez BCP target folder. */
export function yaraneDisketteUncRoot(): string {
  return (
    process.env.PAYDISK_YARANE_DISKETTE_UNC?.trim() ||
    String.raw`\\sqlcluster\MSSQLSERVER\Docs\Documents\Diskette`
  );
}

const BATCH = 3000;

/**
 * Same 11 columns as dbo.ListExporMarakez (Armaghan BCP CSV header row).
 * Money = UniverseSubsidy only (not Local+Universe).
 * Used by diskette export and wizard step «لیست افراد».
 */
export const YARANE_ARMAGHAN_LIST_COLS = [
  "FirstName",
  "LastName",
  "NID",
  "Province",
  "City",
  "Center",
  "Account",
  "Money (RLS)",
  "IsPersonal",
  "NationalId",
  "Category",
] as const;

const COLS = YARANE_ARMAGHAN_LIST_COLS;

type Col = (typeof COLS)[number];

/** SELECT list matching ListExporMarakez (aliases = header names). */
export const YARANE_ARMAGHAN_LIST_SELECT = `
  per.FirstName AS FirstName,
  per.LastName AS LastName,
  per.NID AS NID,
  pr.ProvinceTitle AS Province,
  cit.CityTitle AS City,
  cntr.CenterTitle AS Center,
  p.CenterAccount AS Account,
  cntr.Account AS CenterAccount,
  cntr.IBN AS CenterIbn,
  LTRIM(STR(p.UniverseSubsidy)) AS [Money (RLS)],
  LTRIM(STR(cntr.IsPersonal)) AS IsPersonal,
  cntr.NationalId AS NationalId,
  cntr.CenterId AS CenterId,
  ISNULL(cntr.IsPersonal, 0) AS CenterIsPersonal,
  ssc.CenterSubCatagoryTitle AS Category
`;

function csvEscape(
  v: unknown,
  format: Exclude<
    YaraneExportFormat,
    "financial-doc" | "budget-form" | "night-care-report" | "kalabarg"
  >,
  col: Col,
): string {
  let s = v == null ? "" : String(v);
  // Armaghan wraps values in double-quotes via QUOTENAME(..., char(34))
  if (col === "NID" && s && (format === "csv-excel" || format === "csv")) {
    // Keep digits as text in Excel while still quoting like Armaghan
    const inner = s.replace(/"/g, '""');
    return `"=""${inner}"""`;
  }
  if (format === "tsv") {
    return s.replace(/\t/g, " ").replace(/\r?\n/g, " ");
  }
  return `"${s.replace(/"/g, '""')}"`;
}

function rowLine(
  row: Record<string, unknown>,
  format: Exclude<
    YaraneExportFormat,
    "financial-doc" | "budget-form" | "night-care-report" | "kalabarg"
  >,
): string {
  const sep = format === "tsv" ? "\t" : ",";
  return COLS.map((c) => csvEscape(row[c], format, c)).join(sep);
}

function headerLine(
  format: Exclude<
    YaraneExportFormat,
    "financial-doc" | "budget-form" | "night-care-report" | "kalabarg"
  >,
): string {
  const sep = format === "tsv" ? "\t" : ",";
  // Armaghan writes English header names (FirstName, LastName, …)
  return COLS.map((c) => (format === "tsv" ? c : `"${c}"`)).join(sep);
}

function normalizeIbnScope(scope?: string | null): YaraneExportIbnScope {
  if (scope === "with-ibn" || scope === "without-ibn" || scope === "all") {
    return scope;
  }
  return "all";
}

function normalizeNationScope(
  scope?: string | null,
): YaraneExportNationScope {
  if (scope === "iranian" || scope === "non-iranian" || scope === "all") {
    return scope;
  }
  return "all";
}

/**
 * Destination sheba for a yarane pay row: the center sheba, not the beneficiary.
 * Prefer a standard Center.Account, because pay rows follow Account and Sayah
 * accepts Account when Center.IBN is a different sheba. Fall back to IBN, then
 * the pay-row copy. Callers that alias Center as cntr should replace `Center.`.
 */
export function yaraneShebaSql(): string {
  const account = `NULLIF(NULLIF(LTRIM(RTRIM(Center.Account)), N''), N'null')`;
  const ibn = `NULLIF(NULLIF(LTRIM(RTRIM(Center.IBN)), N''), N'null')`;
  const pay = `NULLIF(NULLIF(LTRIM(RTRIM(p.CenterAccount)), N''), N'null')`;
  return `LTRIM(RTRIM(CASE
    WHEN ${account} LIKE N'IR%' AND LEN(${account}) = 26 THEN ${account}
    WHEN ${ibn} LIKE N'IR%' AND LEN(${ibn}) = 26 THEN ${ibn}
    ELSE COALESCE(${account}, ${ibn}, ${pay}, N'')
  END))`;
}

function yaraneHasShebaSql(): string {
  return `${yaraneShebaSql()} LIKE N'IR%'`;
}

/** Predicate on the center destination sheba. */
export function yaraneIbnScopeSql(scope: YaraneExportIbnScope): string {
  if (scope === "with-ibn") {
    return `AND ${yaraneHasShebaSql()}`;
  }
  if (scope === "without-ibn") {
    return `AND NOT (${yaraneHasShebaSql()})`;
  }
  return "";
}

/** Predicate on Person.IsIranian (same as mostamari diskette). */
export function yaraneNationScopeSql(scope: YaraneExportNationScope): string {
  if (scope === "iranian") {
    return `AND ISNULL(Person.IsIranian, 0) = 1`;
  }
  if (scope === "non-iranian") {
    return `AND ISNULL(Person.IsIranian, 0) = 0`;
  }
  return "";
}

function ibnScopeSql(scope: YaraneExportIbnScope): string {
  return yaraneIbnScopeSql(scope);
}

function mohebCell(s: string): string {
  if (s === "") return "";
  if (/[",\r\n]/.test(s) || /^\d/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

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

export type YaraneExportWindow = {
  offset: number;
  limit: number;
};

function normalizeYaraneWindow(
  win?: YaraneExportWindow | null,
): YaraneExportWindow | null {
  if (!win || !(win.limit > 0)) return null;
  return {
    offset: Math.max(0, Math.floor(win.offset) || 0),
    limit: Math.min(5_000_000, Math.floor(win.limit)),
  };
}

async function* iterateYaraneMohebCsv(
  pool: Awaited<ReturnType<typeof getReadPool>>,
  opts: {
    trId: number;
    payTable: string;
    scopePred: string;
    nationPred: string;
    mohebPred: string;
    overlapPred: string;
    window?: YaraneExportWindow | null;
  },
): AsyncGenerator<string, void, unknown> {
  yield "\uFEFF";
  yield `${MOSTAMARI_MOHEB_COLS.map((c) => mohebCell(c)).join(",")}\r\n`;

  const win = normalizeYaraneWindow(opts.window);
  let offset = win?.offset || 0;
  let remaining = win?.limit ?? Number.POSITIVE_INFINITY;
  const fixes = await loadShebaDownloadFixes(opts.trId, "yarane");
  for (;;) {
    if (remaining <= 0) break;
    const pageSize = Math.min(BATCH, remaining);
    const req = pool.request();
    req.timeout = 120_000;
    req.input("id", sql.Int, opts.trId);
    req.input("offset", sql.Int, offset);
    req.input("pageSize", sql.Int, pageSize);
    const shebaExpr = yaraneShebaSql().replace(/Center\./g, "cntr.");
    const rs = await req.query(`
      SELECT
        cntr.CenterId AS CenterId,
        cntr.BirthDate AS BirthDate,
        LTRIM(RTRIM(ISNULL(cntr.NationalId, N''))) AS NationalId,
        CASE WHEN ISNULL(cntr.IsPersonal, 0) = 1 THEN N'1' ELSE N'0' END AS IsPersonal,
        MAX(${shebaExpr}) AS sheba,
        CONVERT(varchar(30), SUM(CONVERT(bigint, ISNULL(p.UniverseSubsidy, 0)))) AS Money
      FROM ${opts.payTable} p WITH (NOLOCK)
      INNER JOIN dbo.Center cntr WITH (NOLOCK) ON p.CenterId = cntr.CenterId
      INNER JOIN dbo.Person per WITH (NOLOCK) ON per.ID = p.PersonId
      WHERE p.TransactionId = @id
        ${opts.scopePred}
        ${opts.nationPred}
        ${opts.mohebPred}
        ${opts.overlapPred}
      GROUP BY
        cntr.CenterId,
        cntr.BirthDate,
        cntr.NationalId,
        cntr.IsPersonal
      ORDER BY cntr.CenterId
      OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY
    `);
    const rows = rs.recordset as Array<Record<string, unknown>>;
    if (!rows.length) break;
    let chunk = "";
    for (const row of rows) {
      const personal = String(row.IsPersonal ?? "").trim() === "1";
      const saved = fixes.get(String(row.CenterId ?? ""));
      const nid = saved?.nid || downloadNid(row.NationalId, personal) || mohebReceiverNid(row.NationalId);
      const savedSheba = saved?.sheba && /^IR\d{24}$/.test(saved.sheba) ? saved.sheba : "";
      const sheba = savedSheba || downloadSheba(row.sheba);
      const vals = [
        "",
        row.Money == null ? "" : String(row.Money).trim(),
        mohebExecutorNid(),
        String(row.IsPersonal ?? "").trim(),
        formatMohebBirth(row.BirthDate),
        nid,
        sheba,
      ];
      chunk += `${vals.map(mohebCell).join(",")}\r\n`;
    }
    yield chunk;
    remaining -= rows.length;
    if (rows.length < pageSize) break;
    offset += rows.length;
  }
}

/**
 * Stream diskette rows matching Armaghan ListExporMarakez column set.
 * Optional ibnScope / nationScope filter rows; columns stay Armaghan.
 * `payTable` = live or draft (`dbo.PayedMakeOvers_Draft`).
 */
export async function* iterateYaranePayListExport(
  trId: number,
  format: YaraneExportFormat,
  ibnScope: YaraneExportIbnScope = "all",
  opts?: {
    payTable?: "dbo.PayedMakeOvers" | "dbo.PayedMakeOvers_Draft";
    nationScope?: YaraneExportNationScope;
    window?: YaraneExportWindow | null;
  },
): AsyncGenerator<string, void, unknown> {
  if (!Number.isFinite(trId) || trId <= 0) {
    throw new Error("TransactionId نامعتبر");
  }
  const scope = normalizeIbnScope(ibnScope);
  const nation = normalizeNationScope(opts?.nationScope);
  const payTable =
    opts?.payTable === "dbo.PayedMakeOvers_Draft"
      ? "dbo.PayedMakeOvers_Draft"
      : "dbo.PayedMakeOvers";

  if (format === "financial-doc") {
    // Binary .xlsx is served by the export route via buildYaraneFinancialDocXlsx.
    // Text iterator kept only as a fallback TSV dump.
    const { iterateYaraneFinancialDocExport } = await import(
      "@/lib/lab/yarane-financial-doc"
    );
    yield* iterateYaraneFinancialDocExport(trId, scope);
    return;
  }
  if (format === "budget-form") {
    throw new Error("فرم بودجه فقط به‌صورت فایل اکسل از مسیر export باینری سرو می‌شود");
  }
  if (format === "night-care-report") {
    throw new Error("گزارش شبانه‌روزی فقط به‌صورت فایل اکسل از مسیر export باینری سرو می‌شود");
  }
  if (format === "kalabarg") {
    throw new Error("قالب کالابرگ فقط به‌صورت فایل اکسل از مسیر export باینری سرو می‌شود");
  }
  if (format === "person-report") {
    throw new Error("فرم گزارش فقط به‌صورت فایل اکسل از مسیر export باینری سرو می‌شود");
  }

  const scopePred = ibnScopeSql(scope).replace(/Center\./g, "cntr.");
  const nationPred = yaraneNationScopeSql(nation).replace(/Person\./g, "per.");
  const { mohebReturnDraftFilter } = await import("@/lib/lab/moheb-return");
  const mohebPred = await mohebReturnDraftFilter("yarane", payTable, "p");
  const { moveSupply2MultiSupplyPersons, yaraneSupply2OverlapExcludeSql } =
    await import("@/lib/lab/persons-with-multiple-supply-id");
  await moveSupply2MultiSupplyPersons(trId);
  const overlapPred = await yaraneSupply2OverlapExcludeSql(payTable, "p");
  const pool = await getReadPool();
  const fixes = await loadShebaDownloadFixes(trId, "yarane");

  if (format === "moheb-csv" || format === "moheb-xlsx") {
    yield* iterateYaraneMohebCsv(pool, {
      trId,
      payTable,
      scopePred,
      nationPred,
      mohebPred,
      overlapPred,
      window: opts?.window,
    });
    return;
  }

  if (format === "csv" || format === "csv-excel") {
    yield "\uFEFF";
  }
  const listFormat = format as Exclude<
    YaraneExportFormat,
    | "financial-doc"
    | "budget-form"
    | "night-care-report"
    | "kalabarg"
    | "person-report"
    | "moheb-csv"
    | "moheb-xlsx"
  >;
  yield `${headerLine(listFormat)}\r\n`;

  const win = normalizeYaraneWindow(opts?.window);
  let offset = win?.offset || 0;
  let remaining = win?.limit ?? Number.POSITIVE_INFINITY;
  for (;;) {
    if (remaining <= 0) break;
    const pageSize = Math.min(BATCH, remaining);
    const req = pool.request();
    req.timeout = 120_000;
    req.input("id", sql.Int, trId);
    req.input("offset", sql.Int, offset);
    req.input("pageSize", sql.Int, pageSize);
    const rs = await req.query(`
      ;WITH page_ids AS (
        SELECT p.Id
        FROM ${payTable} p WITH (NOLOCK)
        INNER JOIN dbo.Center cntr WITH (NOLOCK) ON p.CenterId = cntr.CenterId
        INNER JOIN dbo.Person per WITH (NOLOCK) ON per.ID = p.PersonId
        INNER JOIN dbo.CenterSubCatagory ssc WITH (NOLOCK)
          ON ssc.CenterSubCatagoryId = cntr.CenterSubCatagoryId
        WHERE p.TransactionId = @id
          ${scopePred.replace(/Center\./g, "cntr.")}
          ${nationPred}
          ${mohebPred}
          ${overlapPred}
        ORDER BY p.Id DESC
        OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY
      )
      SELECT
        ${YARANE_ARMAGHAN_LIST_SELECT}
      FROM page_ids pid
      INNER JOIN ${payTable} AS p WITH (NOLOCK) ON p.Id = pid.Id
      INNER JOIN dbo.Person AS per WITH (NOLOCK) ON per.ID = p.PersonId
      INNER JOIN dbo.Center AS cntr WITH (NOLOCK) ON cntr.CenterId = p.CenterId
      INNER JOIN dbo.City AS cit WITH (NOLOCK) ON cit.CityId = cntr.CityID
      INNER JOIN dbo.Province AS pr WITH (NOLOCK) ON pr.ProvinceId = cit.ProvinceId
      INNER JOIN dbo.CenterSubCatagory AS ssc WITH (NOLOCK)
        ON ssc.CenterSubCatagoryId = cntr.CenterSubCatagoryId
      ORDER BY p.Id DESC
    `);
    const rows = rs.recordset as Record<string, unknown>[];
    if (!rows.length) break;
    let chunk = "";
    for (const row of rows) {
      const personal = Number(row.CenterIsPersonal) === 1;
      const saved = fixes.get(String(row.CenterId ?? ""));
      row.NationalId = saved?.nid || downloadNid(row.NationalId, personal);
      const paySheba = downloadSheba(row.Account);
      const accountSheba = downloadSheba(row.CenterAccount);
      const ibnSheba = downloadSheba(row.CenterIbn);
      const payOk = /^IR\d{24}$/.test(paySheba);
      const savedSheba = saved?.sheba && /^IR\d{24}$/.test(saved.sheba) ? saved.sheba : "";
      row.Account =
        savedSheba ||
        (payOk ? paySheba : "") ||
        (/^IR\d{24}$/.test(accountSheba) ? accountSheba : "") ||
        ibnSheba ||
        paySheba;
      delete row.CenterAccount;
      delete row.CenterIbn;
      chunk += `${rowLine(row, listFormat)}\r\n`;
    }
    yield chunk;
    remaining -= rows.length;
    if (rows.length < pageSize) break;
    offset += rows.length;
  }
}

export async function listYaraneMohebCenterIds(
  trId: number,
  ibnScope: YaraneExportIbnScope = "all",
  opts?: {
    payTable?: "dbo.PayedMakeOvers" | "dbo.PayedMakeOvers_Draft";
    nationScope?: YaraneExportNationScope;
    window?: YaraneExportWindow | null;
  },
): Promise<string[]> {
  if (!Number.isFinite(trId) || trId <= 0) return [];
  const scope = normalizeIbnScope(ibnScope);
  const nation = normalizeNationScope(opts?.nationScope);
  const payTable =
    opts?.payTable === "dbo.PayedMakeOvers_Draft"
      ? "dbo.PayedMakeOvers_Draft"
      : "dbo.PayedMakeOvers";
  const scopePred = ibnScopeSql(scope).replace(/Center\./g, "cntr.");
  const nationPred = yaraneNationScopeSql(nation).replace(/Person\./g, "per.");
  const { mohebReturnDraftFilter } = await import("@/lib/lab/moheb-return");
  const mohebPred = await mohebReturnDraftFilter("yarane", payTable, "p");
  const { moveSupply2MultiSupplyPersons, yaraneSupply2OverlapExcludeSql } =
    await import("@/lib/lab/persons-with-multiple-supply-id");
  await moveSupply2MultiSupplyPersons(trId);
  const overlapPred = await yaraneSupply2OverlapExcludeSql(payTable, "p");
  const win = normalizeYaraneWindow(opts?.window);
  const pool = await getReadPool();
  const req = pool.request();
  req.input("id", sql.Int, trId);
  const pageSql = win
    ? "OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY"
    : "";
  if (win) {
    req.input("offset", sql.Int, win.offset);
    req.input("pageSize", sql.Int, win.limit);
  }
  const rs = await req.query(`
    SELECT cntr.CenterId
    FROM ${payTable} p WITH (NOLOCK)
    INNER JOIN dbo.Center cntr WITH (NOLOCK) ON p.CenterId = cntr.CenterId
    INNER JOIN dbo.Person per WITH (NOLOCK) ON per.ID = p.PersonId
    WHERE p.TransactionId = @id
      ${scopePred}
      ${nationPred}
      ${mohebPred}
      ${overlapPred}
    GROUP BY cntr.CenterId, cntr.BirthDate, cntr.NationalId, cntr.IsPersonal
    ORDER BY cntr.CenterId
    ${pageSql}
  `);
  return (rs.recordset as Array<{ CenterId?: unknown }>).map((row) =>
    String(row.CenterId ?? ""),
  );
}

export async function listYaraneMohebPartitionKeys(
  trId: number,
  ibnScope: YaraneExportIbnScope = "all",
  opts?: {
    payTable?: "dbo.PayedMakeOvers" | "dbo.PayedMakeOvers_Draft";
    nationScope?: YaraneExportNationScope;
  },
): Promise<Array<{ key: string; sheba: string }>> {
  if (!Number.isFinite(trId) || trId <= 0) return [];
  const scope = normalizeIbnScope(ibnScope);
  const nation = normalizeNationScope(opts?.nationScope);
  const payTable =
    opts?.payTable === "dbo.PayedMakeOvers_Draft"
      ? "dbo.PayedMakeOvers_Draft"
      : "dbo.PayedMakeOvers";
  const scopePred = ibnScopeSql(scope).replace(/Center\./g, "cntr.");
  const nationPred = yaraneNationScopeSql(nation).replace(/Person\./g, "per.");
  const { mohebReturnDraftFilter } = await import("@/lib/lab/moheb-return");
  const mohebPred = await mohebReturnDraftFilter("yarane", payTable, "p");
  const { moveSupply2MultiSupplyPersons, yaraneSupply2OverlapExcludeSql } =
    await import("@/lib/lab/persons-with-multiple-supply-id");
  await moveSupply2MultiSupplyPersons(trId);
  const overlapPred = await yaraneSupply2OverlapExcludeSql(payTable, "p");
  const pool = await getReadPool();
  const fixes = await loadShebaDownloadFixes(trId, "yarane");
  const shebaExpr = yaraneShebaSql().replace(/Center\./g, "cntr.");
  const rs = await pool.request().input("id", sql.Int, trId).query(`
    SELECT
      cntr.CenterId AS CenterId,
      MAX(${shebaExpr}) AS sheba
    FROM ${payTable} p WITH (NOLOCK)
    INNER JOIN dbo.Center cntr WITH (NOLOCK) ON p.CenterId = cntr.CenterId
    INNER JOIN dbo.Person per WITH (NOLOCK) ON per.ID = p.PersonId
    WHERE p.TransactionId = @id
      ${scopePred}
      ${nationPred}
      ${mohebPred}
      ${overlapPred}
    GROUP BY cntr.CenterId
    ORDER BY cntr.CenterId
  `);
  return (rs.recordset as Array<Record<string, unknown>>).map((row) => {
    const key = String(row.CenterId ?? "");
    const saved = fixes.get(key);
    const savedSheba = saved?.sheba && /^IR\d{24}$/.test(saved.sheba) ? saved.sheba : "";
    const sheba = savedSheba || downloadSheba(row.sheba);
    return { key, sheba };
  }).filter((row) => row.key);
}

export async function countYaraneMohebCenterRows(
  trId: number,
  ibnScope: YaraneExportIbnScope = "all",
  opts?: {
    payTable?: "dbo.PayedMakeOvers" | "dbo.PayedMakeOvers_Draft";
    nationScope?: YaraneExportNationScope;
  },
): Promise<number> {
  if (!Number.isFinite(trId) || trId <= 0) return 0;
  const scope = normalizeIbnScope(ibnScope);
  const nation = normalizeNationScope(opts?.nationScope);
  const payTable =
    opts?.payTable === "dbo.PayedMakeOvers_Draft"
      ? "dbo.PayedMakeOvers_Draft"
      : "dbo.PayedMakeOvers";
  const scopePred = ibnScopeSql(scope).replace(/Center\./g, "cntr.");
  const nationPred = yaraneNationScopeSql(nation).replace(/Person\./g, "per.");
  const { mohebReturnDraftFilter } = await import("@/lib/lab/moheb-return");
  const mohebPred = await mohebReturnDraftFilter("yarane", payTable, "p");
  const { moveSupply2MultiSupplyPersons, yaraneSupply2OverlapExcludeSql } =
    await import("@/lib/lab/persons-with-multiple-supply-id");
  await moveSupply2MultiSupplyPersons(trId);
  const overlapPred = await yaraneSupply2OverlapExcludeSql(payTable, "p");
  const pool = await getReadPool();
  const rs = await pool.request().input("id", sql.Int, trId).query(`
    SELECT COUNT_BIG(*) AS cnt
    FROM (
      SELECT cntr.CenterId
      FROM ${payTable} p WITH (NOLOCK)
      INNER JOIN dbo.Center cntr WITH (NOLOCK) ON p.CenterId = cntr.CenterId
      INNER JOIN dbo.Person per WITH (NOLOCK) ON per.ID = p.PersonId
      WHERE p.TransactionId = @id
        ${scopePred}
        ${nationPred}
        ${mohebPred}
        ${overlapPred}
      GROUP BY cntr.CenterId
    ) centers
  `);
  return Number(rs.recordset[0]?.cnt || 0);
}

export async function countYaraneExportRows(
  trId: number,
  ibnScope: YaraneExportIbnScope = "all",
  opts?: {
    payTable?: "dbo.PayedMakeOvers" | "dbo.PayedMakeOvers_Draft";
    nationScope?: YaraneExportNationScope;
  },
): Promise<number> {
  if (!Number.isFinite(trId) || trId <= 0) return 0;
  const scope = normalizeIbnScope(ibnScope);
  const nation = normalizeNationScope(opts?.nationScope);
  const payTable =
    opts?.payTable === "dbo.PayedMakeOvers_Draft"
      ? "dbo.PayedMakeOvers_Draft"
      : "dbo.PayedMakeOvers";
  const scopePred = ibnScopeSql(scope).replace(/Center\./g, "cntr.");
  const nationPred = yaraneNationScopeSql(nation).replace(/Person\./g, "per.");
  const { mohebReturnDraftFilter } = await import("@/lib/lab/moheb-return");
  const mohebPred = await mohebReturnDraftFilter("yarane", payTable, "p");
  const { moveSupply2MultiSupplyPersons, yaraneSupply2OverlapExcludeSql } =
    await import("@/lib/lab/persons-with-multiple-supply-id");
  await moveSupply2MultiSupplyPersons(trId);
  const overlapPred = await yaraneSupply2OverlapExcludeSql(payTable, "p");
  const pool = await getReadPool();
  const rs = await pool.request().input("id", sql.Int, trId).query(`
    SELECT COUNT_BIG(*) AS cnt
    FROM ${payTable} p WITH (NOLOCK)
    INNER JOIN dbo.Center cntr WITH (NOLOCK) ON p.CenterId = cntr.CenterId
    INNER JOIN dbo.Person per WITH (NOLOCK) ON per.ID = p.PersonId
    INNER JOIN dbo.CenterSubCatagory ssc WITH (NOLOCK)
      ON ssc.CenterSubCatagoryId = cntr.CenterSubCatagoryId
    WHERE p.TransactionId = @id
      ${scopePred}
      ${nationPred}
      ${mohebPred}
      ${overlapPred}
  `);
  return Number(rs.recordset[0]?.cnt || 0);
}

export function parseYaraneExportWindow(
  searchParams: URLSearchParams,
): YaraneExportWindow | null {
  const partSize = Math.max(
    0,
    Math.floor(Number(searchParams.get("partSize") || 0)),
  );
  const part = Math.max(0, Math.floor(Number(searchParams.get("part") || 0)));
  if (partSize > 0 && part >= 1) {
    return {
      offset: (part - 1) * partSize,
      limit: partSize,
    };
  }
  return null;
}

export function yaraneExportFilename(
  trId: number,
  format: YaraneExportFormat,
  ibnScope: YaraneExportIbnScope = "all",
  opts?: {
    draft?: boolean;
    nationScope?: YaraneExportNationScope;
    part?: number;
    parts?: number;
  },
) {
  const meta = YARANE_EXPORT_FORMATS.find((f) => f.id === format);
  const scopeMeta = YARANE_EXPORT_IBN_SCOPES.find((s) => s.id === ibnScope);
  const nation = normalizeNationScope(opts?.nationScope);
  const nationMeta = YARANE_EXPORT_NATION_SCOPES.find((s) => s.id === nation);
  const ext = meta?.ext || "csv";
  const suffix = scopeMeta?.fileSuffix || "all";
  const nationSuffix =
    nation === "all" ? "" : `-${nationMeta?.fileSuffix || nation}`;
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const kind = opts?.draft ? "draft" : "paylist";
  const partSuffix =
    opts?.part && opts.parts && opts.parts > 1
      ? `-par${String(opts.part).padStart(2, "0")}`
      : "";
  return `yarane-${kind}-${trId}-${suffix}${nationSuffix}-${stamp}${partSuffix}.${ext}`;
}

export function yaraneExportMime(format: YaraneExportFormat) {
  return (
    YARANE_EXPORT_FORMATS.find((f) => f.id === format)?.mime ||
    "text/csv; charset=utf-8"
  );
}

export function parseYaraneExportIbnScope(
  raw: string | null | undefined,
): YaraneExportIbnScope {
  return normalizeIbnScope((raw || "").toLowerCase());
}

export function parseYaraneExportNationScope(
  raw: string | null | undefined,
): YaraneExportNationScope {
  return normalizeNationScope((raw || "").toLowerCase());
}

/**
 * Write Armaghan-format CSV to the Diskette UNC share (same folder as ListExporMarakez BCP).
 * Does not need xp_cmdshell — needs Windows/share write access for the Node process.
 * Uses plain csv (quoted fields like QUOTENAME(...,'"')), no Excel BOM.
 */
export async function writeYaraneArmaghanDisketteFile(
  trId: number,
  fileName: string,
): Promise<{ uncPath: string; bytes: number; ms: number }> {
  if (!Number.isFinite(trId) || trId <= 0) {
    throw new Error("TransactionId نامعتبر");
  }
  const safe = String(fileName || "").trim();
  if (!safe || /[\\/:*?"<>|]/.test(safe) || safe.includes("..")) {
    throw new Error("نام فایل دیسکت نامعتبر است");
  }
  const uncPath = path.win32.join(yaraneDisketteUncRoot(), safe);
  const started = Date.now();
  const stream = createWriteStream(uncPath, { encoding: "utf8", flags: "w" });
  let bytes = 0;

  const write = async (chunk: string) => {
    bytes += Buffer.byteLength(chunk, "utf8");
    if (!stream.write(chunk)) {
      await once(stream, "drain");
    }
  };

  try {
    // No BOM — matches BCP -w output consumed by Armaghan Download
    for await (const chunk of iterateYaranePayListExport(trId, "csv", "all")) {
      if (chunk === "\uFEFF") continue;
      await write(chunk);
    }
    stream.end();
    await once(stream, "finish");
  } catch (err) {
    stream.destroy();
    const raw = err instanceof Error ? err.message : String(err);
    throw new Error(
      `نوشتن فایل روی مسیر ارمغان ناموفق بود (${uncPath}): ${raw}`,
    );
  }

  return { uncPath, bytes, ms: Date.now() - started };
}
