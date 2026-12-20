/**
 * «فرمت سند مالی» — pivots UniverseSubsidy by center into Excel.
 *
 * Template routing by MakeOverSupplyLocationId:
 * - توانبخشی family → docs/templates/توانبخشی.xls (4 header rows, grade bands)
 * - children / other → docs/templates/clickviewformat.xls (dynamic amount bands)
 */
import * as XLSX from "xlsx";
import { getReadPool, sql } from "@/lib/db/pool";
import { isTavanbakhshiSupply } from "@/lib/supply-locations";

export type FinancialDocIbnScope = "all" | "with-ibn" | "without-ibn";

const BATCH_CENTERS = 2000;

/** Fixed headers from docs/templates/توانبخشی.xls (rows 0–3, 47 cols). */
const TAVAN_HEADERS: (string | number)[][] = [
  [
    "",
    "",
    "",
    "",
    "",
    "",
    "کارگاه تولیدی حمایتی/ سایر مراکز روزانه",
    "کارگاه تولیدی حمایتی",
    "کارگاه تولیدی حمایتی",
    "کارگاه تولیدی حمایتی",
    "کارگاه تولیدی حمایتی",
    "کارگاه تولیدی حمایتی",
    "کارگاه تولیدی حمایتی",
    "کارگاه تولیدی حمایتی",
    "کارگاه تولیدی حمایتی",
    "کارگاه تولیدی حمایتی",
    "کارگاه تولیدی حمایتی",
    "مراکز روزانه و حرفه آموزی",
    "مراکز روزانه و حرفه آموزی",
    "مراکز روزانه و حرفه آموزی",
    "مراکز روزانه و حرفه آموزی",
    "مراکز روزانه و حرفه آموزی",
    "مراکز روزانه و حرفه آموزی",
    "مراکز روزانه و حرفه آموزی",
    "مراکز روزانه و حرفه آموزی",
    "مراکز روزانه و حرفه آموزی",
    "مراکز روزانه و حرفه آموزی",
    "مراکز روزانه و حرفه آموزی",
    "مراکز روزانه و حرفه آموزی",
    "مراکز روزانه و حرفه آموزی",
    "مراکز روزانه و حرفه آموزی",
    "مراکز روزانه و حرفه آموزی",
    "مراکز روزانه و حرفه آموزی",
    "مراکز روزانه و حرفه آموزی",
    "مراکز روزانه و حرفه آموزی",
    "مراکز روزانه و حرفه آموزی",
    "مراکز روزانه و حرفه آموزی",
    "مراکز روزانه و حرفه آموزی",
    "مراکز روزانه و حرفه آموزی",
    "مراکز روزانه و حرفه آموزی",
    "مراکز روزانه و حرفه آموزی",
    "مراکز روزانه و حرفه آموزی",
    "مراکز روزانه و حرفه آموزی",
    "مراکز روزانه و حرفه آموزی",
    "مراکز روزانه و حرفه آموزی",
    "جمع کل",
    "جمع کل",
  ],
  [
    "",
    "",
    "",
    "",
    "",
    "",
    "درجه مرکز",
    1,
    1,
    1,
    1,
    1,
    1,
    2,
    2,
    2,
    2,
    1,
    1,
    1,
    1,
    1,
    1,
    1,
    1,
    1,
    1,
    1,
    1,
    1,
    1,
    1,
    1,
    1,
    1,
    2,
    2,
    2,
    2,
    2,
    2,
    2,
    2,
    2,
    2,
    "",
    "",
  ],
  [
    "",
    "",
    "",
    "",
    "",
    "",
    "مبلغ",
    54000000,
    54000000,
    94500000,
    94500000,
    "مجموع",
    "مجموع",
    83500000,
    83500000,
    "مجموع",
    "مجموع",
    50000000,
    50000000,
    62500000,
    62500000,
    76000000,
    76000000,
    85000000,
    85000000,
    100000000,
    100000000,
    106500000,
    106500000,
    120000000,
    120000000,
    170000000,
    170000000,
    "مجموع",
    "مجموع",
    44500000,
    44500000,
    76000000,
    76000000,
    85000000,
    85000000,
    106500000,
    106500000,
    "مجموع",
    "مجموع",
    "",
    "",
  ],
  [
    "استان",
    "شهرستان",
    "نام مرکز",
    "مرکز سرپرست",
    "ماهیت مجوز",
    "شناسه ملی",
    "شماره شبا",
    "تعداد افراد",
    "جمع مبلغ",
    "تعداد افراد",
    "جمع مبلغ",
    "تعداد افراد",
    "جمع مبلغ",
    "تعداد افراد",
    "جمع مبلغ",
    "تعداد افراد",
    "جمع مبلغ",
    "تعداد افراد",
    "جمع مبلغ",
    "تعداد افراد",
    "جمع مبلغ",
    "تعداد افراد",
    "جمع مبلغ",
    "تعداد افراد",
    "جمع مبلغ",
    "تعداد افراد",
    "جمع مبلغ",
    "تعداد افراد",
    "جمع مبلغ",
    "تعداد افراد",
    "جمع مبلغ",
    "تعداد افراد",
    "جمع مبلغ",
    "تعداد افراد",
    "جمع مبلغ",
    "تعداد افراد",
    "جمع مبلغ",
    "تعداد افراد",
    "جمع مبلغ",
    "تعداد افراد",
    "جمع مبلغ",
    "تعداد افراد",
    "جمع مبلغ",
    "تعداد افراد",
    "جمع مبلغ",
    "تعداد افراد",
    "جمع مبلغ",
  ],
];

const TAVAN_COL_COUNT = 47;

type AmountSlot = {
  countCol: number;
  moneyCol: number;
  amount: number;
  category: string;
  grade: number;
  /** Subgroup key for rolling «مجموع» (category|grade). */
  groupKey: string;
};

type SumSlot = {
  countCol: number;
  moneyCol: number;
  kind: "group" | "grand";
  groupKey: string;
};

function parseTavanSlots(): { amounts: AmountSlot[]; sums: SumSlot[] } {
  const h0 = TAVAN_HEADERS[0]!;
  const h1 = TAVAN_HEADERS[1]!;
  const h2 = TAVAN_HEADERS[2]!;
  const amounts: AmountSlot[] = [];
  const sums: SumSlot[] = [];

  for (let c = 7; c + 1 < TAVAN_COL_COUNT; c += 2) {
    const cat = String(h0[c] ?? "");
    const gradeRaw = h1[c];
    const amtRaw = h2[c];
    if (cat === "جمع کل" || (amtRaw === "" && cat.includes("جمع"))) {
      sums.push({
        countCol: c,
        moneyCol: c + 1,
        kind: "grand",
        groupKey: "__grand__",
      });
      continue;
    }
    if (amtRaw === "مجموع") {
      const grade = Number(gradeRaw) || 0;
      sums.push({
        countCol: c,
        moneyCol: c + 1,
        kind: "group",
        groupKey: `${cat}|${grade}`,
      });
      continue;
    }
    const amount = Number(amtRaw);
    if (!Number.isFinite(amount) || amount <= 0) continue;
    const grade = Number(gradeRaw) || 1;
    amounts.push({
      countCol: c,
      moneyCol: c + 1,
      amount,
      category: cat,
      grade,
      groupKey: `${cat}|${grade}`,
    });
  }
  return { amounts, sums };
}

const TAVAN_SLOTS = parseTavanSlots();

function ibnScopeSql(scope: FinancialDocIbnScope): string {
  const sheba = `LTRIM(RTRIM(COALESCE(
    NULLIF(NULLIF(LTRIM(RTRIM(cntr.IBN)), N''), N'null'),
    NULLIF(NULLIF(LTRIM(RTRIM(cntr.Account)), N''), N'null'),
    NULLIF(NULLIF(LTRIM(RTRIM(p.CenterAccount)), N''), N'null'),
    N''
  )))`;
  if (scope === "with-ibn") {
    return `AND ${sheba} LIKE N'IR%'`;
  }
  if (scope === "without-ibn") {
    return `AND NOT (${sheba} LIKE N'IR%')`;
  }
  return "";
}

type CenterAggRow = {
  CenterId: number;
  Province: string;
  City: string;
  Center: string;
  NationalId: string;
  Sheba: string;
  LicenseNature: string;
  ParentCenter: string;
  Category: string;
  Amt: number;
  PersonCount: number;
  MoneySum: number;
};

/** Empty/zero cells match ClickView / توانبخشی templates ("-"). */
function dashOrNum(n: number | null | undefined): string | number {
  if (n == null || !Number.isFinite(n) || n === 0) return "-";
  return Math.trunc(n);
}

function cell(v: unknown): string {
  return String(v ?? "")
    .replace(/\t/g, " ")
    .replace(/\r?\n/g, " ")
    .trim();
}

async function liveOverlapPred(): Promise<string> {
  const { yaraneSupply2OverlapExcludeSql } = await import(
    "@/lib/lab/persons-with-multiple-supply-id"
  );
  const { mohebReturnDraftFilter } = await import("@/lib/lab/moheb-return");
  const overlap = await yaraneSupply2OverlapExcludeSql("dbo.PayedMakeOvers", "p");
  const moheb = await mohebReturnDraftFilter("yarane", "dbo.PayedMakeOvers", "p");
  return `${overlap} ${moheb}`.trim();
}

async function resolveSupplyLocationId(trId: number): Promise<number | null> {
  const pool = await getReadPool();
  const req = pool.request();
  req.timeout = 60_000;
  req.input("id", sql.Int, trId);
  const overlapPred = await liveOverlapPred();
  const rs = await req.query(`
    SELECT TOP 1 p.MakeOverSupplyLocationId AS Id
    FROM dbo.PayedMakeOvers p WITH (NOLOCK)
    WHERE p.TransactionId = @id
      AND p.MakeOverSupplyLocationId IS NOT NULL
      ${overlapPred}
  `);
  const id = Number((rs.recordset as Array<{ Id: number }>)[0]?.Id);
  return Number.isFinite(id) && id > 0 ? id : null;
}

async function loadSubsidyBands(trId: number): Promise<number[]> {
  const pool = await getReadPool();
  const req = pool.request();
  req.timeout = 120_000;
  req.input("id", sql.Int, trId);
  const overlapPred = await liveOverlapPred();
  const rs = await req.query(`
    SELECT DISTINCT CAST(p.UniverseSubsidy AS bigint) AS Amt
    FROM dbo.PayedMakeOvers p WITH (NOLOCK)
    WHERE p.TransactionId = @id
      AND p.UniverseSubsidy IS NOT NULL
      ${overlapPred}
    ORDER BY Amt
  `);
  return (rs.recordset as Array<{ Amt: number }>)
    .map((r) => Number(r.Amt))
    .filter((n) => Number.isFinite(n) && n > 0);
}

function categoryPref(category: string, centerTitle: string): "kargah" | "rozaneh" | null {
  const blob = `${category} ${centerTitle}`;
  if (/کارگاه/.test(blob)) return "kargah";
  if (/روزانه|حرفه‌?آموزی|حرفه آموزی/.test(blob)) return "rozaneh";
  return null;
}

function pickAmountSlot(
  amt: number,
  pref: "kargah" | "rozaneh" | null,
): AmountSlot | null {
  const matches = TAVAN_SLOTS.amounts.filter((s) => s.amount === amt);
  if (!matches.length) return null;

  let pool = matches;
  if (pref === "kargah") {
    const k = matches.filter((s) => /کارگاه/.test(s.category));
    if (k.length) pool = k;
  } else if (pref === "rozaneh") {
    const r = matches.filter((s) => /روزانه|حرفه/.test(s.category));
    if (r.length) pool = r;
  }

  pool.sort((a, b) => a.grade - b.grade || a.countCol - b.countCol);
  return pool[0] || null;
}

async function loadCenterBatches(
  trId: number,
  ibnScope: FinancialDocIbnScope,
): Promise<CenterAggRow[][]> {
  const scopePred = ibnScopeSql(ibnScope);
  const pool = await getReadPool();
  const batches: CenterAggRow[][] = [];
  let afterCenterId = 0;

  for (;;) {
    const req = pool.request();
    req.timeout = 180_000;
    req.input("id", sql.Int, trId);
    req.input("after", sql.BigInt, afterCenterId);
    req.input("pageSize", sql.Int, BATCH_CENTERS);

    const rs = await req.query(`
      ;WITH centers AS (
        SELECT DISTINCT TOP (@pageSize)
          p.CenterId
        FROM dbo.PayedMakeOvers p WITH (NOLOCK)
        INNER JOIN dbo.Center cntr WITH (NOLOCK) ON cntr.CenterId = p.CenterId
        WHERE p.TransactionId = @id
          AND p.CenterId > @after
          ${scopePred}
          ${await liveOverlapPred()}
        ORDER BY p.CenterId
      )
      SELECT
        p.CenterId AS CenterId,
        pr.ProvinceTitle AS Province,
        cit.CityTitle AS City,
        cntr.CenterTitle AS Center,
        LTRIM(RTRIM(ISNULL(cntr.NationalId, N''))) AS NationalId,
        LTRIM(RTRIM(COALESCE(
          NULLIF(NULLIF(LTRIM(RTRIM(cntr.IBN)), N''), N'null'),
          NULLIF(NULLIF(LTRIM(RTRIM(cntr.Account)), N''), N'null'),
          MAX(NULLIF(LTRIM(RTRIM(p.CenterAccount)), N''))
        ))) AS Sheba,
        CASE WHEN ISNULL(cntr.IsPersonal, 0) = 1 THEN N'حقیقی' ELSE N'حقوقی' END AS LicenseNature,
        LTRIM(RTRIM(ISNULL(MAX(parent.CenterTitle), cntr.CenterTitle))) AS ParentCenter,
        LTRIM(RTRIM(ISNULL(MAX(ssc.CenterSubCatagoryTitle), N''))) AS Category,
        CAST(p.UniverseSubsidy AS bigint) AS Amt,
        COUNT_BIG(*) AS PersonCount,
        SUM(CAST(p.UniverseSubsidy AS bigint)) AS MoneySum
      FROM centers c
      INNER JOIN dbo.PayedMakeOvers p WITH (NOLOCK)
        ON p.CenterId = c.CenterId AND p.TransactionId = @id
      INNER JOIN dbo.Center cntr WITH (NOLOCK) ON cntr.CenterId = p.CenterId
      INNER JOIN dbo.City cit WITH (NOLOCK) ON cit.CityId = cntr.CityID
      INNER JOIN dbo.Province pr WITH (NOLOCK) ON pr.ProvinceId = cit.ProvinceId
      LEFT JOIN dbo.Center parent WITH (NOLOCK) ON parent.CenterId = cntr.ParentCenterId
      LEFT JOIN dbo.CenterSubCatagory ssc WITH (NOLOCK)
        ON ssc.CenterSubCatagoryId = cntr.CenterSubCatagoryId
      WHERE 1 = 1
        ${scopePred}
        ${await liveOverlapPred()}
      GROUP BY
        p.CenterId,
        pr.ProvinceTitle,
        cit.CityTitle,
        cntr.CenterTitle,
        cntr.NationalId,
        cntr.IBN,
        cntr.Account,
        cntr.IsPersonal,
        CAST(p.UniverseSubsidy AS bigint)
      ORDER BY p.CenterId, Amt
    `);

    const rows = rs.recordset as CenterAggRow[];
    if (!rows.length) break;

    const byCenter = new Map<number, CenterAggRow[]>();
    for (const row of rows) {
      const id = Number(row.CenterId);
      const list = byCenter.get(id) || [];
      list.push(row);
      byCenter.set(id, list);
    }
    const centerIds = [...byCenter.keys()].sort((a, b) => a - b);
    for (const centerId of centerIds) {
      batches.push(byCenter.get(centerId)!);
    }
    afterCenterId = centerIds[centerIds.length - 1]!;
    if (centerIds.length < BATCH_CENTERS) break;
  }

  return batches;
}

/** توانبخشی.xls layout — fixed amount/grade columns. */
async function buildTavanbakhshiMatrix(
  trId: number,
  ibnScope: FinancialDocIbnScope,
): Promise<(string | number)[][]> {
  const matrix: (string | number)[][] = TAVAN_HEADERS.map((r) => [...r]);
  const batches = await loadCenterBatches(trId, ibnScope);

  const groupTotals = new Map<string, { count: number; money: number }>();
  const amountColTotals = new Map<number, { count: number; money: number }>();
  for (const s of TAVAN_SLOTS.sums) {
    if (s.kind === "group") groupTotals.set(s.groupKey, { count: 0, money: 0 });
  }
  let grandCount = 0;
  let grandMoney = 0;

  for (const parts of batches) {
    const head = parts[0]!;
    const pref = categoryPref(cell(head.Category), cell(head.Center));
    const line: (string | number)[] = new Array(TAVAN_COL_COUNT).fill("-");
    line[0] = cell(head.Province);
    line[1] = cell(head.City);
    line[2] = cell(head.Center);
    line[3] = cell(head.ParentCenter);
    line[4] = cell(head.LicenseNature);
    line[5] = cell(head.NationalId);
    line[6] = cell(head.Sheba);

    const rowGroup = new Map<string, { count: number; money: number }>();
    let rowCount = 0;
    let rowMoney = 0;

    for (const p of parts) {
      const amt = Number(p.Amt);
      const count = Number(p.PersonCount) || 0;
      const money = Number(p.MoneySum) || 0;
      if (!Number.isFinite(amt) || amt <= 0) continue;
      rowCount += count;
      rowMoney += money;

      const slot = pickAmountSlot(amt, pref);
      if (slot) {
        line[slot.countCol] = dashOrNum(count);
        line[slot.moneyCol] = dashOrNum(money);
        const g = rowGroup.get(slot.groupKey) || { count: 0, money: 0 };
        g.count += count;
        g.money += money;
        rowGroup.set(slot.groupKey, g);
        const gt = groupTotals.get(slot.groupKey) || { count: 0, money: 0 };
        gt.count += count;
        gt.money += money;
        groupTotals.set(slot.groupKey, gt);
        const at = amountColTotals.get(slot.countCol) || { count: 0, money: 0 };
        at.count += count;
        at.money += money;
        amountColTotals.set(slot.countCol, at);
      }
    }

    for (const sum of TAVAN_SLOTS.sums) {
      if (sum.kind === "group") {
        const g = rowGroup.get(sum.groupKey);
        line[sum.countCol] = dashOrNum(g?.count);
        line[sum.moneyCol] = dashOrNum(g?.money);
      } else {
        line[sum.countCol] = dashOrNum(rowCount);
        line[sum.moneyCol] = dashOrNum(rowMoney);
      }
    }

    grandCount += rowCount;
    grandMoney += rowMoney;
    matrix.push(line);
  }

  const total: (string | number)[] = new Array(TAVAN_COL_COUNT).fill("");
  total[0] = "Total";
  for (let i = 1; i < 7; i++) total[i] = "";
  for (let c = 7; c < TAVAN_COL_COUNT; c++) total[c] = "-";

  for (const slot of TAVAN_SLOTS.amounts) {
    const at = amountColTotals.get(slot.countCol);
    total[slot.countCol] = dashOrNum(at?.count);
    total[slot.moneyCol] = dashOrNum(at?.money);
  }
  for (const sum of TAVAN_SLOTS.sums) {
    if (sum.kind === "group") {
      const g = groupTotals.get(sum.groupKey);
      total[sum.countCol] = dashOrNum(g?.count);
      total[sum.moneyCol] = dashOrNum(g?.money);
    } else {
      total[sum.countCol] = dashOrNum(grandCount);
      total[sum.moneyCol] = dashOrNum(grandMoney);
    }
  }
  matrix.push(total);

  return matrix;
}

/** clickviewformat.xls layout — dynamic amount bands. */
async function buildClickviewMatrix(
  trId: number,
  ibnScope: FinancialDocIbnScope,
): Promise<(string | number)[][]> {
  const bands = await loadSubsidyBands(trId);
  const matrix: (string | number)[][] = [];

  const h0: (string | number)[] = ["", "", "", "", "", "", "مبلغ"];
  for (const b of bands) {
    h0.push(b, b);
  }
  h0.push("مجموع", "مجموع");
  matrix.push(h0);

  const h1: (string | number)[] = [
    "استان",
    "شهرستان",
    "نام مرکز",
    "شناسه ملی",
    "شماره شبا",
    "ماهیت مجوز",
    "مرکز سرپرست",
  ];
  for (let i = 0; i < bands.length; i++) {
    h1.push("تعداد افراد", "مبلغ به ریال");
  }
  h1.push("تعداد افراد", "مبلغ به ریال");
  matrix.push(h1);

  const batches = await loadCenterBatches(trId, ibnScope);
  const bandTotals = new Map<number, { count: number; money: number }>();
  for (const b of bands) bandTotals.set(b, { count: 0, money: 0 });
  let grandCount = 0;
  let grandMoney = 0;

  for (const parts of batches) {
    const head = parts[0]!;
    const byAmt = new Map<number, { count: number; money: number }>();
    let rowCount = 0;
    let rowMoney = 0;
    for (const p of parts) {
      const amt = Number(p.Amt);
      const count = Number(p.PersonCount) || 0;
      const money = Number(p.MoneySum) || 0;
      if (!Number.isFinite(amt) || amt <= 0) continue;
      byAmt.set(amt, { count, money });
      rowCount += count;
      rowMoney += money;
      const tot = bandTotals.get(amt) || { count: 0, money: 0 };
      tot.count += count;
      tot.money += money;
      bandTotals.set(amt, tot);
    }
    grandCount += rowCount;
    grandMoney += rowMoney;

    const line: (string | number)[] = [
      cell(head.Province),
      cell(head.City),
      cell(head.Center),
      cell(head.NationalId),
      cell(head.Sheba),
      cell(head.LicenseNature),
      cell(head.ParentCenter),
    ];
    for (const b of bands) {
      const cellBand = byAmt.get(b);
      line.push(dashOrNum(cellBand?.count), dashOrNum(cellBand?.money));
    }
    line.push(dashOrNum(rowCount), dashOrNum(rowMoney));
    matrix.push(line);
  }

  const total: (string | number)[] = ["Total", "", "", "", "", "", ""];
  for (const b of bands) {
    const t = bandTotals.get(b) || { count: 0, money: 0 };
    total.push(dashOrNum(t.count), dashOrNum(t.money));
  }
  total.push(dashOrNum(grandCount), dashOrNum(grandMoney));
  matrix.push(total);

  return matrix;
}

/** Build AOA matrix; picks توانبخشی vs ClickView from supply location. */
export async function buildYaraneFinancialDocMatrix(
  trId: number,
  ibnScope: FinancialDocIbnScope = "all",
): Promise<(string | number)[][]> {
  if (!Number.isFinite(trId) || trId <= 0) {
    throw new Error("TransactionId نامعتبر");
  }

  const supplyId = await resolveSupplyLocationId(trId);
  if (supplyId != null && isTavanbakhshiSupply(supplyId)) {
    return buildTavanbakhshiMatrix(trId, ibnScope);
  }
  return buildClickviewMatrix(trId, ibnScope);
}

function financialDocHeaderRows(matrix: (string | number)[][]): number {
  return String(matrix[0]?.[6] ?? "") === "مبلغ" ? 2 : 4;
}

/** Center rows only — headers and the Total line stay out of the count. */
export function countYaraneFinancialDocDataRows(
  matrix: (string | number)[][],
): number {
  const headers = financialDocHeaderRows(matrix);
  return Math.max(0, matrix.length - headers - 1);
}

function sliceFinancialDocMatrix(
  matrix: (string | number)[][],
  window?: { offset: number; limit: number } | null,
): (string | number)[][] {
  if (!window || !(window.limit > 0) || matrix.length < 2) return matrix;
  const headers = financialDocHeaderRows(matrix);
  const data = matrix.slice(headers, matrix.length - 1);
  const offset = Math.max(0, Math.floor(window.offset) || 0);
  const part = data.slice(offset, offset + window.limit);
  const sliced = [...matrix.slice(0, headers), ...part];
  if (offset + window.limit >= data.length) {
    sliced.push(matrix[matrix.length - 1]!);
  }
  return sliced;
}

/** Real Excel workbook (.xlsx). */
export async function buildYaraneFinancialDocXlsx(
  trId: number,
  ibnScope: FinancialDocIbnScope = "all",
  window?: { offset: number; limit: number } | null,
): Promise<Buffer> {
  const matrix = sliceFinancialDocMatrix(
    await buildYaraneFinancialDocMatrix(trId, ibnScope),
    window,
  );
  const sheet = XLSX.utils.aoa_to_sheet(matrix);
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, "Sheet1");
  const out = XLSX.write(book, {
    type: "buffer",
    bookType: "xlsx",
    compression: true,
  });
  return Buffer.isBuffer(out) ? out : Buffer.from(out as ArrayBuffer);
}

/** @deprecated Prefer buildYaraneFinancialDocXlsx — kept for text streaming callers. */
export async function* iterateYaraneFinancialDocExport(
  trId: number,
  ibnScope: FinancialDocIbnScope = "all",
): AsyncGenerator<string, void, unknown> {
  const matrix = await buildYaraneFinancialDocMatrix(trId, ibnScope);
  yield "\uFEFF";
  for (const row of matrix) {
    yield `${row.map((c) => String(c)).join("\t")}\r\n`;
  }
}

export function yaraneFinancialDocFilename(
  trId: number,
  ibnScope: FinancialDocIbnScope = "all",
  part?: { part: number; parts: number },
) {
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const suffix =
    part && part.parts > 1
      ? `-par${String(part.part).padStart(2, "0")}`
      : "";
  return `yarane-financial-doc-${trId}-${ibnScope}-${stamp}${suffix}.xlsx`;
}
