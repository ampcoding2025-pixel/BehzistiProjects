import * as XLSX from "xlsx";
import { getReadPool, sql } from "@/lib/db/pool";
import { resolveYaranePayTable } from "@/lib/lab/calc-draft";
import { formatJalaliMonthTitleFa } from "@/lib/format";

type CenterSummaryRow = {
  Province: string | null;
  City: string | null;
  SupplyLocationId: number | string | null;
  CenterId: number;
  Center: string | null;
  NationalId: string | null;
  Account: string | null;
  Tedad: number | string;
  MoneySum: number | string;
  MinMoney: number | string;
  MaxMoney: number | string;
};

async function getCenterSummaryFilters(
  payTable: "dbo.PayedMakeOvers_Draft" | "dbo.PayedMakeOvers",
) {
  const { yaraneSupply2OverlapExcludeSql } = await import(
    "@/lib/lab/persons-with-multiple-supply-id"
  );
  const overlapPred = await yaraneSupply2OverlapExcludeSql(payTable, "p");
  const { mohebReturnDraftFilter } = await import("@/lib/lab/moheb-return");
  const mohebPred = await mohebReturnDraftFilter("yarane", payTable, "p");
  return { overlapPred, mohebPred };
}

export async function countYaraneCenterSummaryRows(
  trId: number,
): Promise<number> {
  if (!Number.isFinite(trId) || trId <= 0) return 0;
  const payTable = await resolveYaranePayTable(trId);
  const { overlapPred, mohebPred } = await getCenterSummaryFilters(payTable);
  const pool = await getReadPool();
  const rs = await pool.request().input("id", sql.Int, trId).query(`
    SELECT COUNT_BIG(*) AS cnt
    FROM (
      SELECT
        pr.ProvinceTitle,
        cit.CityTitle,
        p.MakeOverSupplyLocationId,
        cntr.CenterId,
        cntr.CenterTitle,
        cntr.NationalId,
        p.CenterAccount
      FROM ${payTable} AS p WITH (NOLOCK)
      INNER JOIN dbo.Center AS cntr WITH (NOLOCK) ON cntr.CenterId = p.CenterId
      INNER JOIN dbo.City AS cit WITH (NOLOCK) ON cit.CityId = cntr.CityID
      INNER JOIN dbo.Province AS pr WITH (NOLOCK) ON pr.ProvinceId = cit.ProvinceId
      WHERE p.TransactionId = @id
        ${mohebPred}
        ${overlapPred}
      GROUP BY
        pr.ProvinceTitle,
        cit.CityTitle,
        p.MakeOverSupplyLocationId,
        cntr.CenterId,
        cntr.CenterTitle,
        cntr.NationalId,
        p.CenterAccount
    ) AS centerRows
  `);
  return Number(rs.recordset[0]?.cnt || 0);
}

export async function buildYaraneCenterSummaryXlsx(
  trId: number,
  window?: { offset: number; limit: number } | null,
): Promise<Buffer> {
  if (!Number.isFinite(trId) || trId <= 0) {
    throw new Error("TransactionId نامعتبر");
  }
  const payTable = await resolveYaranePayTable(trId);
  const { overlapPred, mohebPred } = await getCenterSummaryFilters(payTable);
  const pool = await getReadPool();
  const header = await pool.request().input("id", sql.Int, trId).query(`
    SELECT Date FROM dbo.MakeOverTransactions WITH (NOLOCK) WHERE Id = @id
  `);
  if (!header.recordset[0]) {
    throw new Error("تراکنش یارانه پیدا نشد");
  }
  const dateRaw = header.recordset[0].Date;
  let dateIso = "";
  if (dateRaw instanceof Date) {
    const y = dateRaw.getUTCFullYear();
    const m = String(dateRaw.getUTCMonth() + 1).padStart(2, "0");
    const d = String(dateRaw.getUTCDate()).padStart(2, "0");
    dateIso = `${y}-${m}-${d}`;
  } else if (dateRaw != null) {
    dateIso = String(dateRaw).slice(0, 10);
  }
  const monthLabel = formatJalaliMonthTitleFa(
    dateIso || new Date().toISOString(),
  );

  const req = pool.request();
  req.timeout = 180_000;
  req.input("id", sql.Int, trId);
  const windowed = !!window && window.limit > 0;
  if (windowed) {
    req.input("rowOffset", sql.Int, Math.max(0, window!.offset));
    req.input("rowLimit", sql.Int, window!.limit);
  }
  const rs = await req.query(`
    SELECT
      pr.ProvinceTitle AS Province,
      cit.CityTitle AS City,
      p.MakeOverSupplyLocationId AS SupplyLocationId,
      cntr.CenterId AS CenterId,
      cntr.CenterTitle AS Center,
      LTRIM(RTRIM(ISNULL(cntr.NationalId, N''))) AS NationalId,
      p.CenterAccount AS Account,
      COUNT_BIG(*) AS Tedad,
      SUM(CONVERT(decimal(38, 0), ISNULL(p.UniverseSubsidy, 0))) AS MoneySum,
      MIN(CONVERT(decimal(38, 0), ISNULL(p.UniverseSubsidy, 0))) AS MinMoney,
      MAX(CONVERT(decimal(38, 0), ISNULL(p.UniverseSubsidy, 0))) AS MaxMoney
    FROM ${payTable} AS p WITH (NOLOCK)
    INNER JOIN dbo.Center AS cntr WITH (NOLOCK) ON cntr.CenterId = p.CenterId
    INNER JOIN dbo.City AS cit WITH (NOLOCK) ON cit.CityId = cntr.CityID
    INNER JOIN dbo.Province AS pr WITH (NOLOCK) ON pr.ProvinceId = cit.ProvinceId
    WHERE p.TransactionId = @id
      ${mohebPred}
      ${overlapPred}
    GROUP BY
      pr.ProvinceTitle,
      cit.CityTitle,
      p.MakeOverSupplyLocationId,
      cntr.CenterId,
      cntr.CenterTitle,
      cntr.NationalId,
      p.CenterAccount
    ORDER BY
      pr.ProvinceTitle,
      cit.CityTitle,
      cntr.CenterTitle,
      cntr.CenterId,
      p.CenterAccount
    ${windowed ? "OFFSET @rowOffset ROWS FETCH NEXT @rowLimit ROWS ONLY" : ""}
  `);
  const rows = rs.recordset as CenterSummaryRow[];
  if (!rows.length && !windowed) {
    throw new Error("فرم گزارش برای این تراکنش ردیف پرداخت ندارد");
  }

  const matrix: (string | number)[][] = [
    [`گزارش تجمیعی مراکز یارانه ${monthLabel}`],
    [
      "استان",
      "شهر",
      "شناسه محل تأمین",
      "شناسه مرکز",
      "نام مرکز",
      "شناسه ملی مرکز",
      "حساب مرکز",
      "تعداد",
      "مبلغ",
    ],
  ];
  let totalCount = 0;
  let totalMoney = 0;
  const summaries = new Map<
    number,
    {
      count: number;
      money: number;
      minMoney: number;
      maxMoney: number;
      centers: Set<number>;
    }
  >();
  const allCenters = new Set<number>();
  for (const row of rows) {
    const count = Number(row.Tedad) || 0;
    const money = Number(row.MoneySum) || 0;
    const supplyLocationId = Number(row.SupplyLocationId) || 0;
    const centerId = Number(row.CenterId) || 0;
    const minMoney = Number(row.MinMoney) || 0;
    const maxMoney = Number(row.MaxMoney) || 0;
    totalCount += count;
    totalMoney += money;
    allCenters.add(centerId);
    const summary = summaries.get(supplyLocationId) || {
      count: 0,
      money: 0,
      minMoney,
      maxMoney,
      centers: new Set<number>(),
    };
    summary.count += count;
    summary.money += money;
    summary.minMoney = Math.min(summary.minMoney, minMoney);
    summary.maxMoney = Math.max(summary.maxMoney, maxMoney);
    summary.centers.add(centerId);
    summaries.set(supplyLocationId, summary);
    matrix.push([
      String(row.Province || ""),
      String(row.City || ""),
      supplyLocationId,
      centerId,
      String(row.Center || ""),
      String(row.NationalId || ""),
      String(row.Account || ""),
      count,
      money,
    ]);
  }
  matrix.push(["جمع کل", "", "", "", "", "", "", totalCount, totalMoney]);
  matrix.push([]);
  matrix.push(["خلاصه محل تأمین"]);
  matrix.push([
    "شناسه محل تأمین",
    "تعداد افراد",
    "مبلغ هر نفر",
    "جمع مبلغ",
    "مراکز یکتا",
  ]);
  for (const [supplyLocationId, summary] of [...summaries].sort(
    ([a], [b]) => a - b,
  )) {
    matrix.push([
      supplyLocationId,
      summary.count,
      summary.minMoney === summary.maxMoney ? summary.minMoney : "متغیر",
      summary.money,
      summary.centers.size,
    ]);
  }
  matrix.push(["جمع کل", totalCount, "", totalMoney, allCenters.size]);

  const book = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet(matrix);
  sheet["!cols"] = [
    { wch: 20 },
    { wch: 20 },
    { wch: 18 },
    { wch: 16 },
    { wch: 30 },
    { wch: 22 },
    { wch: 24 },
    { wch: 16 },
    { wch: 20 },
  ];
  XLSX.utils.book_append_sheet(book, sheet, "گزارش مراکز");
  const out = XLSX.write(book, {
    type: "buffer",
    bookType: "xlsx",
    compression: true,
  });
  return Buffer.isBuffer(out) ? out : Buffer.from(out as ArrayBuffer);
}

export function yaraneCenterSummaryFilename(
  trId: number,
  part?: { part: number; parts: number },
) {
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const suffix =
    part && part.parts > 1
      ? `-part${String(part.part).padStart(2, "0")}`
      : "";
  return `yarane-center-summary-${trId}-${stamp}${suffix}.xlsx`;
}
