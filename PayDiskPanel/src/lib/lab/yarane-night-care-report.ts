import { readFileSync } from "fs";
import path from "path";
import * as XLSX from "xlsx";
import { getReadPool, sql } from "@/lib/db/pool";
import {
  yaraneSupply2OverlapExcludeSql,
} from "@/lib/lab/persons-with-multiple-supply-id";
import { mohebReturnDraftFilter } from "@/lib/lab/moheb-return";
import {
  yaraneIbnScopeSql,
  yaraneShebaSql,
  type YaraneExportIbnScope,
} from "@/lib/lab/yarane-export";

type PayTable = "dbo.PayedMakeOvers" | "dbo.PayedMakeOvers_Draft";

type NightCareCategory = {
  count: number;
  amount: number;
};

type NightCareCenter = {
  centerId: number;
  province: string;
  center: string;
  licenseNature: string;
  nationalId: string;
  sheba: string;
  categories: NightCareCategory[];
  totalCount: number;
  totalAmount: number;
};

type NightCareReport = { rows: NightCareCenter[] };

type AggregateRow = {
  CenterId: number;
  Province: string | null;
  Center: string | null;
  LicenseNature: string | null;
  NationalId: string | null;
  Sheba: string | null;
  Amount: number;
  IsSpecial: number;
  PersonCount: number;
  AmountSum: number;
};

const SUPPLY_ID = 2;
const CATEGORY_AMOUNTS = [
  126_000_000,
  140_500_000,
  156_500_000,
  172_000_000,
  172_000_000,
  210_000_000,
] as const;
const TEMPLATE_PATH = path.join(
  process.cwd(),
  "ReportFormat",
  "شبانه روزی.xlsx",
);

function categoryIndex(amount: number, isSpecial: number): number {
  if (amount === 126_000_000) return 0;
  if (amount === 140_500_000) return 1;
  if (amount === 156_500_000) return 2;
  if (
    amount === 172_000_000 ||
    amount === 252_000_000 ||
    amount === 255_000_000
  ) {
    return isSpecial === 1 ? 4 : 3;
  }
  if (amount === 210_000_000) return 5;
  return -1;
}

export async function hasYaraneNightCareRows(
  trId: number,
  payTable: PayTable,
): Promise<boolean> {
  if (!Number.isFinite(trId) || trId <= 0) {
    throw new Error("TransactionId نامعتبر");
  }
  const pool = await getReadPool();
  const rs = await pool.request().input("id", sql.Int, trId).query(`
    SELECT CASE WHEN EXISTS (
      SELECT 1
      FROM ${payTable} WITH (NOLOCK)
      WHERE TransactionId = @id AND MakeOverSupplyLocationId = ${SUPPLY_ID}
    ) THEN 1 ELSE 0 END AS available
  `);
  return Number(rs.recordset[0]?.available) === 1;
}

async function loadNightCareReport(
  trId: number,
  payTable: PayTable,
  ibnScope: YaraneExportIbnScope,
): Promise<NightCareReport> {
  if (!(await hasYaraneNightCareRows(trId, payTable))) {
    throw new Error("گزارش شبانه‌روزی فقط برای تراکنش دارای محل تأمین ۲ است");
  }

  const pool = await getReadPool();
  const overlapPred = await yaraneSupply2OverlapExcludeSql(payTable, "p");
  const mohebPred = await mohebReturnDraftFilter("yarane", payTable, "p");
  const ibnPred = yaraneIbnScopeSql(ibnScope).replace(/Center\./g, "cntr.");
  const shebaExpr = yaraneShebaSql().replace(/Center\./g, "cntr.");
  const req = pool.request();
  req.timeout = 180_000;
  req.input("id", sql.Int, trId);
  const rs = await req.query(`
    SELECT
      p.CenterId AS CenterId,
      LTRIM(RTRIM(ISNULL(pr.ProvinceTitle, N''))) AS Province,
      LTRIM(RTRIM(ISNULL(cntr.CenterTitle, N''))) AS Center,
      CASE WHEN ISNULL(cntr.IsPersonal, 0) = 1 THEN N'حقیقی' ELSE N'حقوقی' END AS LicenseNature,
      LTRIM(RTRIM(ISNULL(cntr.NationalId, N''))) AS NationalId,
      MAX(${shebaExpr}) AS Sheba,
      CAST(p.UniverseSubsidy AS bigint) AS Amount,
      ISNULL(p.IsSpecial, 0) AS IsSpecial,
      COUNT_BIG(*) AS PersonCount,
      SUM(CONVERT(decimal(38, 0), ISNULL(p.UniverseSubsidy, 0))) AS AmountSum
    FROM ${payTable} AS p WITH (NOLOCK)
    INNER JOIN dbo.Center AS cntr WITH (NOLOCK) ON cntr.CenterId = p.CenterId
    INNER JOIN dbo.City AS cit WITH (NOLOCK) ON cit.CityId = cntr.CityID
    INNER JOIN dbo.Province AS pr WITH (NOLOCK) ON pr.ProvinceId = cit.ProvinceId
    WHERE p.TransactionId = @id
      AND p.MakeOverSupplyLocationId = ${SUPPLY_ID}
      AND ISNULL(p.UniverseSubsidy, 0) <> 0
      ${ibnPred}
      ${overlapPred}
      ${mohebPred}
    GROUP BY
      p.CenterId,
      pr.ProvinceTitle,
      cntr.CenterTitle,
      cntr.IsPersonal,
      cntr.NationalId,
      CAST(p.UniverseSubsidy AS bigint),
      ISNULL(p.IsSpecial, 0)
    ORDER BY pr.ProvinceTitle, cntr.CenterTitle, p.CenterId, Amount
  `);

  const byCenter = new Map<number, NightCareCenter>();
  for (const raw of rs.recordset as AggregateRow[]) {
    const category = categoryIndex(
      Number(raw.Amount),
      Number(raw.IsSpecial) === 1 ? 1 : 0,
    );
    if (category < 0) {
      throw new Error(
        `مبلغ ${Number(raw.Amount).toLocaleString("en-US")} در قالب شبانه‌روزی تعریف نشده است`,
      );
    }
    const centerId = Number(raw.CenterId);
    let row = byCenter.get(centerId);
    if (!row) {
      row = {
        centerId,
        province: String(raw.Province || ""),
        center: String(raw.Center || ""),
        licenseNature: String(raw.LicenseNature || ""),
        nationalId: String(raw.NationalId || ""),
        sheba: String(raw.Sheba || ""),
        categories: CATEGORY_AMOUNTS.map(() => ({ count: 0, amount: 0 })),
        totalCount: 0,
        totalAmount: 0,
      };
      byCenter.set(centerId, row);
    }
    const count = Number(raw.PersonCount) || 0;
    const amount = Number(raw.AmountSum) || 0;
    row.categories[category]!.count += count;
    row.categories[category]!.amount += amount;
    row.totalCount += count;
    row.totalAmount += amount;
  }

  return { rows: [...byCenter.values()] };
}

function reportMatrix(
  rows: NightCareCenter[],
  rowOffset: number,
): (string | number)[][] {
  const matrix = rows.map((row, i) => {
    const line: (string | number)[] = [
      rowOffset + i + 1,
      row.province,
      row.center,
      row.licenseNature,
      row.nationalId,
      row.sheba,
    ];
    for (const category of row.categories) {
      line.push(category.count, category.amount);
    }
    line.push(row.totalCount, row.totalAmount, row.totalCount, row.totalAmount);
    return line;
  });
  const totals = rows.reduce(
    (sum, row) => {
      row.categories.forEach((category, i) => {
        sum.categories[i]!.count += category.count;
        sum.categories[i]!.amount += category.amount;
      });
      sum.count += row.totalCount;
      sum.amount += row.totalAmount;
      return sum;
    },
    {
      categories: CATEGORY_AMOUNTS.map(() => ({ count: 0, amount: 0 })),
      count: 0,
      amount: 0,
    },
  );
  const totalLine: (string | number)[] = ["Total", "", "", "", "", ""];
  for (const category of totals.categories) {
    totalLine.push(category.count, category.amount);
  }
  totalLine.push(totals.count, totals.amount, totals.count, totals.amount);
  matrix.push(totalLine);
  return matrix;
}

export async function countYaraneNightCareReportRows(
  trId: number,
  payTable: PayTable,
  ibnScope: YaraneExportIbnScope = "all",
): Promise<number> {
  const report = await loadNightCareReport(trId, payTable, ibnScope);
  return report.rows.length;
}

export async function buildYaraneNightCareReportXlsx(
  trId: number,
  payTable: PayTable,
  ibnScope: YaraneExportIbnScope = "all",
  window?: { offset: number; limit: number } | null,
): Promise<Buffer> {
  const report = await loadNightCareReport(trId, payTable, ibnScope);
  const offset = window ? Math.max(0, Math.floor(window.offset) || 0) : 0;
  const limit =
    window && window.limit > 0
      ? Math.min(5_000_000, Math.floor(window.limit))
      : report.rows.length;
  const rows = report.rows.slice(offset, offset + limit);
  const matrix = reportMatrix(rows, offset);

  const workbook = XLSX.read(
    readFileSync(TEMPLATE_PATH),
    { type: "buffer", cellStyles: true },
  );
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) throw new Error("برگه‌ای در قالب شبانه‌روزی پیدا نشد");
  const sheet = workbook.Sheets[sheetName]!;
  const oldRange = XLSX.utils.decode_range(sheet["!ref"] || "A1:V3");
  const columnCount = 22;
  if (oldRange.e.c !== columnCount - 1 || oldRange.e.r < 3) {
    throw new Error("ساختار قالب شبانه‌روزی باید ۲۲ ستون و سه سطر سرستون داشته باشد");
  }
  const dataStyles = Array.from({ length: columnCount }, (_, column) => {
    return sheet[XLSX.utils.encode_cell({ r: 3, c: column })]?.s;
  });
  const totalStyles = Array.from({ length: columnCount }, (_, column) => {
    return sheet[
      XLSX.utils.encode_cell({ r: oldRange.e.r, c: column })
    ]?.s;
  });

  for (let row = 3; row <= oldRange.e.r; row += 1) {
    for (let column = 0; column < columnCount; column += 1) {
      delete sheet[XLSX.utils.encode_cell({ r: row, c: column })];
    }
  }
  XLSX.utils.sheet_add_aoa(sheet, matrix, { origin: { r: 3, c: 0 } });
  for (let row = 0; row < matrix.length; row += 1) {
    const styles = row === matrix.length - 1 ? totalStyles : dataStyles;
    for (let column = 0; column < columnCount; column += 1) {
      const cell = sheet[XLSX.utils.encode_cell({ r: row + 3, c: column })];
      if (cell && styles[column]) cell.s = styles[column];
    }
  }
  sheet["!cols"] = sheet["!cols"]?.slice(0, columnCount);
  sheet["!ref"] = XLSX.utils.encode_range({
    s: { r: 0, c: 0 },
    e: { r: matrix.length + 2, c: columnCount - 1 },
  });

  const output = XLSX.write(workbook, {
    type: "buffer",
    bookType: "xlsx",
    compression: true,
    cellStyles: true,
  });
  return Buffer.isBuffer(output) ? output : Buffer.from(output as ArrayBuffer);
}

export function yaraneNightCareReportFilename(
  trId: number,
  part?: { part: number; parts: number },
): string {
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const suffix =
    part && part.parts > 1
      ? `-part${String(part.part).padStart(2, "0")}`
      : "";
  return `yarane-night-care-${trId}-${stamp}${suffix}.xlsx`;
}
