/**
 * «فرم بودجه» — center pivot for wizard report + Excel download.
 */
import * as XLSX from "xlsx";
import { getReadPool, sql } from "@/lib/db/pool";
import { resolveYaranePayTable } from "@/lib/lab/calc-draft";
import { formatJalaliMonthTitleFa } from "@/lib/format";
import {
  loadYaraneCenterReportFormats,
  matchYaraneCenterReportFormat,
  type YaraneCenterReportFormat,
} from "@/lib/yarane/center-report-formats";

export type YaraneCenterReportBandCell = {
  count: number;
  money: number;
};

export type YaraneCenterReportRow = {
  rowNo: number;
  province: string;
  center: string;
  nationalId: string;
  account: string;
  licenseNature: string;
  bands: Record<string, YaraneCenterReportBandCell>;
  totalCount: number;
  totalMoney: number;
};

export type YaraneCenterReportResult = {
  ok: true;
  formatId: string;
  title: string;
  monthLabel: string;
  bands: number[];
  /** Optional grade/group labels keyed by amount string */
  bandLabels?: Record<string, string>;
  colLabels: {
    nationalId: string;
    account: string;
    licenseNature: string;
  };
  rows: YaraneCenterReportRow[];
  totals: {
    bands: Record<string, YaraneCenterReportBandCell>;
    totalCount: number;
    totalMoney: number;
  };
  payTable: string;
  supplyLocationIds: number[];
};

const DEFAULT_COL_LABELS = {
  nationalId: "شناسه ملی",
  account: "شماره حساب",
  licenseNature: "ماهیت مجوز",
};

type AggPart = {
  CenterId: number;
  Province: string;
  Center: string;
  NationalId: string;
  Account: string;
  LicenseNature: string;
  Amt: number;
  PersonCount: number;
  MoneySum: number;
};

function bandKey(amt: number) {
  return String(Math.trunc(amt));
}

function resolveBands(
  format: YaraneCenterReportFormat,
  present: number[],
): number[] {
  const set = new Set<number>();
  for (const b of format.fixedBands) {
    if (Number.isFinite(b) && b > 0) set.add(Math.trunc(b));
  }
  if (format.includeDynamicBands) {
    for (const b of present) {
      if (Number.isFinite(b) && b > 0) set.add(Math.trunc(b));
    }
  }
  return [...set].sort((a, b) => a - b);
}

async function loadTxnMeta(trId: number): Promise<{
  dateIso: string;
  supplyIds: number[];
  payTable: string;
}> {
  const { moveSupply2MultiSupplyPersons } = await import(
    "@/lib/lab/persons-with-multiple-supply-id"
  );
  await moveSupply2MultiSupplyPersons(trId);
  const payTable = await resolveYaranePayTable(trId);
  const pool = await getReadPool();
  const hdr = await pool.request().input("id", sql.BigInt, trId).query(`
    SELECT Date FROM dbo.MakeOverTransactions WITH (NOLOCK) WHERE Id=@id
  `);
  const dateRaw = hdr.recordset[0]?.Date;
  let dateIso = "";
  if (dateRaw instanceof Date) {
    // SQL date → midnight UTC; use UTC parts to avoid day shift.
    const y = dateRaw.getUTCFullYear();
    const m = String(dateRaw.getUTCMonth() + 1).padStart(2, "0");
    const d = String(dateRaw.getUTCDate()).padStart(2, "0");
    dateIso = `${y}-${m}-${d}`;
  } else if (dateRaw != null) {
    dateIso = String(dateRaw).slice(0, 10);
  }

  const supplies = await pool.request().input("id", sql.Int, trId).query(`
    SELECT DISTINCT p.MakeOverSupplyLocationId AS Id
    FROM ${payTable} AS p WITH (NOLOCK)
    WHERE p.TransactionId=@id AND p.MakeOverSupplyLocationId IS NOT NULL
  `);
  const supplyIds = (supplies.recordset as Array<{ Id: number }>)
    .map((r) => Number(r.Id))
    .filter((n) => n > 0)
    .sort((a, b) => a - b);

  return { dateIso, supplyIds, payTable };
}

async function loadCenterParts(
  trId: number,
  payTable: string,
): Promise<AggPart[]> {
  const pool = await getReadPool();
  const { yaraneSupply2OverlapExcludeSql } = await import(
    "@/lib/lab/persons-with-multiple-supply-id"
  );
  const overlapPred = await yaraneSupply2OverlapExcludeSql(payTable, "p");
  const { mohebReturnDraftFilter } = await import("@/lib/lab/moheb-return");
  const mohebPred = await mohebReturnDraftFilter("yarane", payTable, "p");
  const req = pool.request();
  req.timeout = 180_000;
  req.input("id", sql.Int, trId);
  const rs = await req.query(`
    SELECT
      p.CenterId AS CenterId,
      pr.ProvinceTitle AS Province,
      cntr.CenterTitle AS Center,
      LTRIM(RTRIM(ISNULL(cntr.NationalId, N''))) AS NationalId,
      LTRIM(RTRIM(COALESCE(
        NULLIF(NULLIF(LTRIM(RTRIM(cntr.IBN)), N''), N'null'),
        NULLIF(NULLIF(LTRIM(RTRIM(cntr.Account)), N''), N'null'),
        NULLIF(NULLIF(LTRIM(RTRIM(MAX(p.CenterAccount))), N''), N'null'),
        N''
      ))) AS Account,
      CASE WHEN ISNULL(cntr.IsPersonal, 0) = 1 THEN N'حقیقی' ELSE N'حقوقی' END AS LicenseNature,
      CAST(p.UniverseSubsidy AS bigint) AS Amt,
      COUNT_BIG(*) AS PersonCount,
      SUM(CAST(p.UniverseSubsidy AS bigint)) AS MoneySum
    FROM ${payTable} p WITH (NOLOCK)
    INNER JOIN dbo.Center cntr WITH (NOLOCK) ON cntr.CenterId = p.CenterId
    INNER JOIN dbo.City cit WITH (NOLOCK) ON cit.CityId = cntr.CityID
    INNER JOIN dbo.Province pr WITH (NOLOCK) ON pr.ProvinceId = cit.ProvinceId
    WHERE p.TransactionId = @id
      ${overlapPred}
      ${mohebPred}
    GROUP BY
      p.CenterId,
      pr.ProvinceTitle,
      cntr.CenterTitle,
      cntr.NationalId,
      cntr.Account,
      cntr.IBN,
      cntr.IsPersonal,
      CAST(p.UniverseSubsidy AS bigint)
    ORDER BY pr.ProvinceTitle, cntr.CenterTitle, Amt
  `);
  return rs.recordset as AggPart[];
}

/**
 * Build center pivot for wizard report step when txn supplies match a format.
 * Returns null when no admin format applies or there are no pay rows.
 */
export async function buildYaraneCenterReport(
  trId: number,
): Promise<YaraneCenterReportResult | null> {
  if (!Number.isFinite(trId) || trId <= 0) return null;

  const { dateIso, supplyIds, payTable } = await loadTxnMeta(trId);
  if (!supplyIds.length) return null;

  const { formats } = await loadYaraneCenterReportFormats();
  const matched = matchYaraneCenterReportFormat(formats, supplyIds);
  // Supplies without an admin pivot still download a center budget sheet
  // built from the amounts actually calculated on this transaction.
  const format: YaraneCenterReportFormat = matched ?? {
    id: "generic",
    titleTemplate: "فرم بودجه یارانه {month}",
    supplyLocationIds: supplyIds,
    fixedBands: [],
    includeDynamicBands: true,
  };

  const parts = await loadCenterParts(trId, payTable);
  if (!parts.length) return null;

  const presentAmts = [
    ...new Set(
      parts
        .map((p) => Math.trunc(Number(p.Amt)))
        .filter((n) => Number.isFinite(n) && n > 0),
    ),
  ];
  const bands = resolveBands(format, presentAmts);
  const monthLabel = formatJalaliMonthTitleFa(dateIso || new Date().toISOString());
  const title = format.titleTemplate.replace(/\{month\}/g, monthLabel);

  const byCenter = new Map<number, AggPart[]>();
  for (const p of parts) {
    const id = Number(p.CenterId);
    const list = byCenter.get(id) || [];
    list.push(p);
    byCenter.set(id, list);
  }

  const centerIds = [...byCenter.keys()];
  const rows: YaraneCenterReportRow[] = [];
  const totalsBands: Record<string, YaraneCenterReportBandCell> = {};
  for (const b of bands) totalsBands[bandKey(b)] = { count: 0, money: 0 };
  let grandCount = 0;
  let grandMoney = 0;

  let rowNo = 0;
  for (const centerId of centerIds) {
    const group = byCenter.get(centerId)!;
    const head = group[0]!;
    const bandsMap: Record<string, YaraneCenterReportBandCell> = {};
    for (const b of bands) bandsMap[bandKey(b)] = { count: 0, money: 0 };
    let totalCount = 0;
    let totalMoney = 0;
    for (const p of group) {
      const amt = Math.trunc(Number(p.Amt));
      const count = Number(p.PersonCount) || 0;
      const money = Number(p.MoneySum) || 0;
      if (!Number.isFinite(amt) || amt <= 0) continue;
      totalCount += count;
      totalMoney += money;
      const key = bandKey(amt);
      if (bandsMap[key]) {
        bandsMap[key]!.count += count;
        bandsMap[key]!.money += money;
        totalsBands[key]!.count += count;
        totalsBands[key]!.money += money;
      }
    }
    grandCount += totalCount;
    grandMoney += totalMoney;
    rowNo += 1;
    rows.push({
      rowNo,
      province: String(head.Province || ""),
      center: String(head.Center || ""),
      nationalId: String(head.NationalId || ""),
      account: String(head.Account || ""),
      licenseNature: String(head.LicenseNature || ""),
      bands: bandsMap,
      totalCount,
      totalMoney,
    });
  }

  return {
    ok: true,
    formatId: format.id,
    title,
    monthLabel,
    bands,
    ...(format.bandLabels ? { bandLabels: format.bandLabels } : {}),
    colLabels: {
      nationalId:
        format.colLabels?.nationalId || DEFAULT_COL_LABELS.nationalId,
      account: format.colLabels?.account || DEFAULT_COL_LABELS.account,
      licenseNature:
        format.colLabels?.licenseNature || DEFAULT_COL_LABELS.licenseNature,
    },
    rows,
    totals: {
      bands: totalsBands,
      totalCount: grandCount,
      totalMoney: grandMoney,
    },
    payTable,
    supplyLocationIds: supplyIds,
  };
}

function bandHeaderLabel(
  report: YaraneCenterReportResult,
  amount: number,
): string {
  const key = String(amount);
  const labeled = report.bandLabels?.[key]?.trim();
  if (labeled) return labeled;
  return amount.toLocaleString("en-US");
}

function dashOrNum(n: number): string | number {
  if (!Number.isFinite(n) || n === 0) return "-";
  return Math.trunc(n);
}

/** AOA matrix matching فرم بودجه headers. */
export function yaraneBudgetFormMatrix(
  report: YaraneCenterReportResult,
): (string | number)[][] {
  const bands = report.bands;
  const cols = report.colLabels || DEFAULT_COL_LABELS;
  const useGradeLabels = !!(
    report.bandLabels && Object.keys(report.bandLabels).length
  );
  const matrix: (string | number)[][] = [];
  matrix.push([report.title]);
  const h0: (string | number)[] = ["", "", "", "", "", ""];
  for (const b of bands) {
    const label = bandHeaderLabel(report, b);
    h0.push(label, label);
  }
  h0.push("جمع کل", "جمع کل");
  matrix.push(h0);
  const h1: (string | number)[] = [
    "ردیف",
    "نام استان",
    "نام مرکز",
    cols.nationalId,
    cols.licenseNature,
    cols.account,
  ];
  for (const b of bands) {
    h1.push("تعداد", useGradeLabels ? b : "مبلغ");
  }
  h1.push("تعداد", "مبلغ");
  matrix.push(h1);

  for (const r of report.rows) {
    const line: (string | number)[] = [
      r.rowNo,
      r.province,
      r.center,
      r.nationalId,
      r.licenseNature,
      r.account,
    ];
    for (const b of bands) {
      const cell = r.bands[String(b)];
      line.push(dashOrNum(cell?.count || 0), dashOrNum(cell?.money || 0));
    }
    line.push(dashOrNum(r.totalCount), dashOrNum(r.totalMoney));
    matrix.push(line);
  }

  const total: (string | number)[] = ["جمع", "", "", "", "", ""];
  for (const b of bands) {
    const cell = report.totals.bands[String(b)];
    total.push(dashOrNum(cell?.count || 0), dashOrNum(cell?.money || 0));
  }
  total.push(
    dashOrNum(report.totals.totalCount),
    dashOrNum(report.totals.totalMoney),
  );
  matrix.push(total);
  return matrix;
}

export async function countYaraneBudgetFormRows(trId: number): Promise<number> {
  const report = await buildYaraneCenterReport(trId);
  return report?.rows.length || 0;
}

function sliceBudgetReport(
  report: YaraneCenterReportResult,
  window?: { offset: number; limit: number } | null,
): YaraneCenterReportResult {
  if (!window || !(window.limit > 0)) return report;
  const offset = Math.max(0, Math.floor(window.offset) || 0);
  const rows = report.rows.slice(offset, offset + window.limit).map((row, i) => ({
    ...row,
    rowNo: offset + i + 1,
  }));
  return { ...report, rows };
}

export async function buildYaraneBudgetFormXlsx(
  trId: number,
  window?: { offset: number; limit: number } | null,
): Promise<Buffer> {
  const report = await buildYaraneCenterReport(trId);
  if (!report) {
    throw new Error(
      "فرم بودجه برای این تراکنش ردیف محاسبه‌شده ندارد",
    );
  }
  const matrix = yaraneBudgetFormMatrix(sliceBudgetReport(report, window));
  const bandCount = report.bands.length;
  const totalStart = 6 + bandCount * 2;
  const dataColumnCount = totalStart + 2;
  const templateColumnCount = Math.max(17, dataColumnCount);
  for (const row of matrix) {
    while (row.length < templateColumnCount) row.push("");
  }
  const sheet = XLSX.utils.aoa_to_sheet(matrix);
  const merges: XLSX.Range[] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: dataColumnCount - 1 } },
    ...Array.from({ length: 6 }, (_, c) => ({
      s: { r: 1, c },
      e: { r: 2, c },
    })),
    ...Array.from({ length: bandCount }, (_, i) => ({
      s: { r: 1, c: 6 + i * 2 },
      e: { r: 1, c: 7 + i * 2 },
    })),
    {
      s: { r: 1, c: totalStart },
      e: { r: 1, c: totalStart + 1 },
    },
    {
      s: { r: matrix.length - 1, c: 0 },
      e: { r: matrix.length - 1, c: 4 },
    },
  ];
  sheet["!merges"] = merges;
  const templateWidths = [
    8.5, 22, 56.75, 15.63, 34.38, 16.38,
  ];
  const templateBandWidths = [
    [17.63, 17.63],
    [17.63, 14.5],
    [5.75, 17.63],
    [8.38, 15.38],
  ];
  const widths = [...templateWidths];
  for (let i = 0; i < bandCount; i++) {
    widths.push(...(templateBandWidths[i] || [17.63, 17.63]));
  }
  widths.push(10.63, 14.25);
  while (widths.length < templateColumnCount) widths.push(8.5);
  sheet["!cols"] = widths.map((wch) => ({ wch }));
  sheet["!rows"] = matrix.map((_, row) => ({
    hpt: row === 0 ? 44.25 : 24,
  }));
  sheet["!autofilter"] = {
    ref: `B2:${XLSX.utils.encode_col(dataColumnCount - 1)}${matrix.length}`,
  };
  const numberFormat = "#,##0";
  for (let r = 3; r < matrix.length; r++) {
    for (let c = 0; c < dataColumnCount; c++) {
      const cell = sheet[XLSX.utils.encode_cell({ r, c })] as
        | XLSX.CellObject
        | undefined;
      if (!cell || cell.t !== "n" || typeof cell.v !== "number") continue;
      cell.z = numberFormat;
      cell.w = XLSX.SSF.format(numberFormat, cell.v);
    }
  }
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, "نهایی");
  const out = XLSX.write(book, {
    type: "buffer",
    bookType: "xlsx",
    compression: true,
  });
  return Buffer.isBuffer(out) ? out : Buffer.from(out as ArrayBuffer);
}

export function yaraneBudgetFormFilename(
  trId: number,
  part?: { part: number; parts: number },
) {
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const suffix =
    part && part.parts > 1
      ? `-par${String(part.part).padStart(2, "0")}`
      : "";
  return `yarane-budget-form-${trId}-${stamp}${suffix}.xlsx`;
}
