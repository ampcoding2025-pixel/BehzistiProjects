/**
 * Person-list «فرم گزارش» for mostamari supplies 51 / 52 / 53
 * (نگهداری فرزندان: زیستی / جد پدری / جایگزین).
 * Multi-supply → one combined table (not separate tables per supply).
 */
import * as XLSX from "xlsx";
import { getReadPool, sql } from "@/lib/db/pool";
import { resolveMostamariPayTable } from "@/lib/lab/calc-draft";
import { formatJalaliMonthTitleFa } from "@/lib/format";
import {
  getMostamariType,
  type MostamariTypeId,
} from "@/lib/mostamari/types";

/** Only these ContinusPaymentSupplyLocationId values use this Excel layout. */
export const MOSTAMARI_PERSON_REPORT_SUPPLIES = [51, 52, 53] as const;

export const SUPPLY_SHORT_FA: Record<number, string> = {
  51: "تحت سرپرستی پدر یا مادر زیستی",
  52: "تحت سرپرستی جد پدری",
  53: "خانواده جایگزین و فرزندان مستقل",
};

export type MostamariPersonReportRow = {
  rowNo: number;
  province: string;
  firstName: string;
  lastName: string;
  nid: string;
  sheba: string;
  money: number;
  supplyLocationId?: number;
  /** Short label for multi-supply combined table */
  supplyLabel?: string;
};

/** Kept for callers that still read per-supply stats. */
export type MostamariPersonReportSection = {
  supplyLocationId: number;
  title: string;
  rows: MostamariPersonReportRow[];
  totalMoney: number;
  totalCount: number;
  perPersonMoney?: number | null;
  preview?: boolean;
};

export type MostamariPersonReportResult = {
  ok: true;
  title: string;
  monthLabel: string;
  /** Combined rows (all supplies), renumbered — one table. */
  rows: MostamariPersonReportRow[];
  totalMoney: number;
  totalCount: number;
  payTable: string;
  supplyLocationIds: number[];
  /** True when more than one supply → show نوع سرپرستی column. */
  multiSupply: boolean;
  preview?: boolean;
  sections: MostamariPersonReportSection[];
};

const TITLE_BY_SUPPLY: Record<number, string> = {
  51: "کمک به نگهداری کودکان و نوجوانان در خانواده {month} (تحت سرپرستی پدر یا مادر زیستی)",
  52: "کمک به نگهداری کودکان و نوجوانان در خانواده {month} (تحت سرپرستی جد پدری)",
  53: "کمک به نگهداری کودکان و نوجوانان در خانواده {month} (خانواده جایگزین و فرزندان مستقل)",
};

export function mostamariPersonReportTitle(
  supplyLocationId: number,
  monthLabel: string,
): string {
  const tpl =
    TITLE_BY_SUPPLY[supplyLocationId] ||
    `گزارش مستمری محل تأمین ${supplyLocationId} {month}`;
  return tpl.replace(/\{month\}/g, monthLabel);
}

function toIsoDate(raw: unknown): string {
  if (raw instanceof Date) {
    const y = raw.getUTCFullYear();
    const m = String(raw.getUTCMonth() + 1).padStart(2, "0");
    const d = String(raw.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  if (raw == null) return "";
  return String(raw).slice(0, 10);
}

export function isMostamariPersonReportSupply(id: number) {
  return (MOSTAMARI_PERSON_REPORT_SUPPLIES as readonly number[]).includes(id);
}

async function personReportPayFilter(payTable: string): Promise<string> {
  const { mohebReturnDraftFilter } = await import("@/lib/lab/moheb-return");
  const moheb = await mohebReturnDraftFilter("mostamari", payTable, "p");
  const { mostamariNotPaidColumnsPresent, sqlIsPayable } = await import(
    "@/lib/lab/pay-not-paid"
  );
  const hold = (await mostamariNotPaidColumnsPresent().catch(() => false))
    ? `AND ${sqlIsPayable("p")}`
    : "";
  return `${hold} ${moheb}`.trim();
}

async function loadSection(
  pool: Awaited<ReturnType<typeof getReadPool>>,
  payTable: string,
  trId: number,
  supplyId: number,
  monthLabel: string,
  previewLimit: number,
  payFilter: string,
  window?: { offset: number; limit: number } | null,
): Promise<MostamariPersonReportSection | null> {
  const totReq = pool.request();
  totReq.timeout = 120_000;
  totReq.input("id", sql.Int, trId);
  totReq.input("sid", sql.Int, supplyId);
  const totRs = await totReq.query(`
    SELECT
      COUNT_BIG(*) AS cnt,
      SUM(CONVERT(bigint, ISNULL(p.Money, 0))) AS moneySum,
      MIN(CONVERT(bigint, ISNULL(p.Money, 0))) AS minMoney,
      MAX(CONVERT(bigint, ISNULL(p.Money, 0))) AS maxMoney
    FROM ${payTable} AS p WITH (NOLOCK)
    WHERE p.TransactionId = @id
      AND p.SupplyLocationId = @sid
      ${payFilter}
  `);
  const totalCount = Number(totRs.recordset[0]?.cnt || 0);
  const totalMoney = Number(totRs.recordset[0]?.moneySum || 0);
  if (totalCount <= 0) return null;

  const topClause =
    previewLimit > 0 ? `TOP (${Math.min(500, previewLimit)})` : "";
  const windowed = !!window && window.limit > 0;

  const req = pool.request();
  req.timeout = 180_000;
  req.input("id", sql.Int, trId);
  req.input("sid", sql.Int, supplyId);
  if (windowed) {
    req.input("rowOffset", sql.Int, Math.max(0, window!.offset));
    req.input("rowLimit", sql.Int, window!.limit);
  }
  const rs = await req.query(`
    SELECT ${windowed ? "" : topClause}
      LTRIM(RTRIM(ISNULL(pr.ProvinceTitle, N''))) AS Province,
      LTRIM(RTRIM(ISNULL(Person.FirstName, N''))) AS FirstName,
      LTRIM(RTRIM(ISNULL(Person.LastName, N''))) AS LastName,
      LTRIM(RTRIM(ISNULL(Person.NID, N''))) AS NID,
      LTRIM(RTRIM(ISNULL(i.ShebaNumber, N''))) AS Sheba,
      CONVERT(bigint, ISNULL(p.Money, 0)) AS Money,
      p.SupplyLocationId AS SupplyLocationId,
      p.Id AS PayId
    FROM ${payTable} AS p WITH (NOLOCK)
    INNER JOIN dbo.Person WITH (NOLOCK) ON p.PersonId = Person.ID
    LEFT JOIN dbo.Center AS cntr WITH (NOLOCK)
      ON cntr.CenterId = p.CenterRegistrarId
    LEFT JOIN dbo.City AS cit WITH (NOLOCK) ON cit.CityId = cntr.CityID
    LEFT JOIN dbo.Province AS pr WITH (NOLOCK) ON pr.ProvinceId = cit.ProvinceId
    LEFT JOIN dbo.IBN_AccountNumber_Calculate AS i WITH (NOLOCK)
      ON LTRIM(RTRIM(i.AccountNumber)) COLLATE DATABASE_DEFAULT
       = LTRIM(RTRIM(p.AccountNumber)) COLLATE DATABASE_DEFAULT
    WHERE p.TransactionId = @id
      AND p.SupplyLocationId = @sid
      ${payFilter}
    ORDER BY pr.ProvinceTitle, Person.LastName, Person.FirstName, p.Id
    ${windowed ? "OFFSET @rowOffset ROWS FETCH NEXT @rowLimit ROWS ONLY" : ""}
  `);

  const raw = rs.recordset as Array<{
    Province: string;
    FirstName: string;
    LastName: string;
    NID: string;
    Sheba: string;
    Money: number;
    SupplyLocationId: number;
  }>;
  if (!raw.length) return null;

  const label = SUPPLY_SHORT_FA[supplyId] || `محل تأمین ${supplyId}`;
  const rows: MostamariPersonReportRow[] = raw.map((r, i) => ({
    rowNo: i + 1,
    province: String(r.Province || ""),
    firstName: String(r.FirstName || ""),
    lastName: String(r.LastName || ""),
    nid: String(r.NID || ""),
    sheba: String(r.Sheba || ""),
    money: Number(r.Money) || 0,
    supplyLocationId: Number(r.SupplyLocationId) || supplyId,
    supplyLabel: label,
  }));

  return {
    supplyLocationId: supplyId,
    title: mostamariPersonReportTitle(supplyId, monthLabel),
    rows,
    totalMoney,
    totalCount,
    perPersonMoney:
      Number(totRs.recordset[0]?.minMoney) ===
      Number(totRs.recordset[0]?.maxMoney)
        ? Number(totRs.recordset[0]?.minMoney || 0)
        : null,
    preview: previewLimit > 0 && totalCount > rows.length,
  };
}

/**
 * Build person-list report — one combined table for all supplies 51/52/53.
 */
export async function countMostamariPersonReportRows(
  trId: number,
  opts?: { preferDraft?: boolean },
): Promise<number> {
  if (!Number.isFinite(trId) || trId <= 0) return 0;
  const payTable = await resolveMostamariPayTable(trId, {
    preferDraft: !!opts?.preferDraft,
  });
  const payFilter = await personReportPayFilter(payTable);
  const pool = await getReadPool();
  const rs = await pool.request().input("id", sql.Int, trId).query(`
    SELECT COUNT_BIG(*) AS cnt
    FROM ${payTable} AS p WITH (NOLOCK)
    INNER JOIN dbo.Person WITH (NOLOCK) ON p.PersonId = Person.ID
    WHERE p.TransactionId = @id
      AND p.SupplyLocationId IS NOT NULL
      ${payFilter}
  `);
  return Number(rs.recordset[0]?.cnt || 0);
}

export async function buildMostamariPersonReport(
  trId: number,
  opts?: {
    typeIds?: MostamariTypeId[];
    previewLimit?: number;
    supplyLocationIds?: number[];
    /** Diskette download: include every supply on the transaction. */
    allSupplies?: boolean;
    preferDraft?: boolean;
    rowOffset?: number;
    rowLimit?: number;
  },
): Promise<MostamariPersonReportResult | null> {
  if (!Number.isFinite(trId) || trId <= 0) return null;
  const payTable = await resolveMostamariPayTable(trId, {
    preferDraft: !!opts?.preferDraft,
  });
  const pool = await getReadPool();

  const hdr = await pool.request().input("id", sql.BigInt, trId).query(`
    SELECT RelatedTo, RegistrationDate, Title, Description
    FROM dbo.PayedTransaction WITH (NOLOCK)
    WHERE Id = @id
  `);
  const h = hdr.recordset[0];
  if (!h) return null;
  const dateIso =
    toIsoDate(h.RelatedTo) ||
    toIsoDate(h.RegistrationDate) ||
    new Date().toISOString().slice(0, 10);
  const monthLabel = formatJalaliMonthTitleFa(dateIso);

  const supplyList = MOSTAMARI_PERSON_REPORT_SUPPLIES.join(",");
  const supplyFilter = opts?.allSupplies
    ? "AND SupplyLocationId IS NOT NULL"
    : `AND SupplyLocationId IN (${supplyList})`;
  const supplyRs = await pool.request().input("id", sql.Int, trId).query(`
    SELECT DISTINCT SupplyLocationId AS Id
    FROM ${payTable} WITH (NOLOCK)
    WHERE TransactionId = @id
      ${supplyFilter}
    ORDER BY SupplyLocationId
  `);
  let supplyIds = (supplyRs.recordset as Array<{ Id: number }>)
    .map((r) => Number(r.Id))
    .filter((n) => n > 0);

  if (!supplyIds.length) return null;

  const fromTypes: number[] = [];
  if (opts?.typeIds?.length) {
    for (const tid of opts.typeIds) {
      const t = getMostamariType(tid);
      const sid = Number(t?.supplyLocationId || 0);
      if (
        sid > 0 &&
        isMostamariPersonReportSupply(sid) &&
        !fromTypes.includes(sid)
      ) {
        fromTypes.push(sid);
      }
    }
  }
  const preferred = [
    ...fromTypes,
    ...(opts?.supplyLocationIds || [])
      .map(Number)
      .filter((n) => isMostamariPersonReportSupply(n)),
  ].filter((n, i, a) => a.indexOf(n) === i);
  if (preferred.length) {
    const have = new Set(supplyIds);
    const ordered = preferred.filter((id) => have.has(id));
    for (const id of supplyIds) {
      if (!ordered.includes(id)) ordered.push(id);
    }
    supplyIds = ordered;
  }

  const previewLimit =
    opts?.previewLimit != null && opts.previewLimit > 0
      ? Math.min(500, Math.floor(opts.previewLimit))
      : 0;

  const payFilter = await personReportPayFilter(payTable);
  const rowLimit =
    opts?.rowLimit != null && opts.rowLimit > 0
      ? Math.floor(opts.rowLimit)
      : 0;
  let skip = Math.max(0, Math.floor(opts?.rowOffset || 0));
  let remain = rowLimit;
  const sections: MostamariPersonReportSection[] = [];
  for (const sid of supplyIds) {
    if (rowLimit > 0 && remain <= 0) break;
    const section = await loadSection(
      pool,
      payTable,
      trId,
      sid,
      monthLabel,
      previewLimit,
      payFilter,
      rowLimit > 0 ? { offset: skip, limit: remain } : null,
    );
    if (!section) {
      const countReq = pool.request();
      countReq.input("id", sql.Int, trId);
      countReq.input("sid", sql.Int, sid);
      const countRs = await countReq.query(`
        SELECT COUNT_BIG(*) AS cnt
        FROM ${payTable} AS p WITH (NOLOCK)
        WHERE p.TransactionId = @id
          AND p.SupplyLocationId = @sid
          ${payFilter}
      `);
      const count = Number(countRs.recordset[0]?.cnt || 0);
      if (rowLimit > 0) skip = Math.max(0, skip - count);
      continue;
    }
    if (rowLimit > 0) {
      skip = 0;
      remain -= section.rows.length;
    }
    sections.push(section);
  }
  if (!sections.length) return null;

  // Keep full supply totals on every download part, even when this window
  // only contains rows from some of the supplies.
  const totalReq = pool.request();
  totalReq.timeout = 120_000;
  totalReq.input("id", sql.Int, trId);
  const totalRs = await totalReq.query(`
    SELECT
      p.SupplyLocationId AS sid,
      COUNT_BIG(*) AS cnt,
      SUM(CONVERT(bigint, ISNULL(p.Money, 0))) AS moneySum,
      MIN(CONVERT(bigint, ISNULL(p.Money, 0))) AS minMoney,
      MAX(CONVERT(bigint, ISNULL(p.Money, 0))) AS maxMoney
    FROM ${payTable} AS p WITH (NOLOCK)
    INNER JOIN dbo.Person WITH (NOLOCK) ON p.PersonId = Person.ID
    WHERE p.TransactionId = @id
      AND p.SupplyLocationId IN (${supplyIds.join(",")})
      ${payFilter}
    GROUP BY p.SupplyLocationId
  `);
  const totals = new Map<
    number,
    { count: number; money: number; perPersonMoney: number | null }
  >();
  for (const row of totalRs.recordset as Array<{
    sid: number;
    cnt: number;
    moneySum: number;
    minMoney: number;
    maxMoney: number;
  }>) {
    totals.set(Number(row.sid), {
      count: Number(row.cnt || 0),
      money: Number(row.moneySum || 0),
      perPersonMoney:
        Number(row.minMoney) === Number(row.maxMoney)
          ? Number(row.minMoney || 0)
          : null,
    });
  }
  const sectionBySupply = new Map(
    sections.map((section) => [section.supplyLocationId, section]),
  );
  const summarySections: MostamariPersonReportSection[] = [];
  for (const sid of supplyIds) {
    const tot = totals.get(sid);
    if (!tot || tot.count <= 0) continue;
    const existing = sectionBySupply.get(sid);
    summarySections.push({
      supplyLocationId: sid,
      title: mostamariPersonReportTitle(sid, monthLabel),
      rows: existing?.rows || [],
      totalMoney: tot.money,
      totalCount: tot.count,
      perPersonMoney: tot.perPersonMoney,
      preview: existing?.preview,
    });
  }

  const multiSupply = summarySections.length > 1;
  const combined: MostamariPersonReportRow[] = [];
  for (const section of sections) {
    for (const r of section.rows) {
      combined.push({
        ...r,
        rowNo: combined.length + 1,
        supplyLabel:
          r.supplyLabel ||
          SUPPLY_SHORT_FA[section.supplyLocationId] ||
          `محل ${section.supplyLocationId}`,
      });
    }
  }

  const totalCount = summarySections.reduce((s, x) => s + x.totalCount, 0);
  const totalMoney = summarySections.reduce((s, x) => s + x.totalMoney, 0);
  const first = summarySections[0] || sections[0]!;

  return {
    ok: true,
    title: multiSupply
      ? `کمک به نگهداری کودکان و نوجوانان در خانواده ${monthLabel}`
      : first.title,
    monthLabel,
    rows: combined,
    totalMoney,
    totalCount,
    payTable,
    supplyLocationIds: summarySections.map((s) => s.supplyLocationId),
    multiSupply,
    preview: sections.some((s) => !!s.preview),
    sections: summarySections,
  };
}

export function mostamariPersonReportSectionMatrix(
  section: MostamariPersonReportSection,
): (string | number)[][] {
  const matrix: (string | number)[][] = [];
  matrix.push([section.title]);
  matrix.push([
    "ردیف",
    "استان",
    "نام",
    "نام خانوادگی",
    "کد ملی",
    "شبای محاسبه شده",
    "مبلغ پرداختی",
  ]);
  for (const r of section.rows) {
    matrix.push([
      r.rowNo,
      r.province,
      r.firstName,
      r.lastName,
      r.nid,
      r.sheba || "",
      r.money || 0,
    ]);
  }
  matrix.push(["جمع کل", "", "", "", "", "", section.totalMoney || 0]);
  return matrix;
}

/** One person table, then supply count/amount summary. */
export function mostamariPersonReportMatrix(
  report: MostamariPersonReportResult,
): (string | number)[][] {
  const sections =
    report.sections?.length > 0
      ? report.sections
      : [
          {
            supplyLocationId: report.supplyLocationIds[0] || 0,
            title: report.title,
            rows: report.rows,
            totalMoney: report.totalMoney,
            totalCount: report.totalCount,
          },
        ];
  const multi = report.multiSupply || sections.length > 1;
  const matrix: (string | number)[][] = [];
  matrix.push([report.title]);
  const header: (string | number)[] = [
    "ردیف",
    "استان",
    "نام",
    "نام خانوادگی",
    "کد ملی",
    "شبای محاسبه شده",
    "مبلغ پرداختی",
  ];
  if (multi) header.splice(1, 0, "محل تأمین");
  matrix.push(header);
  for (const r of report.rows) {
    const line: (string | number)[] = [
      r.rowNo,
      r.province,
      r.firstName,
      r.lastName,
      r.nid,
      r.sheba || "",
      r.money || 0,
    ];
    if (multi) line.splice(1, 0, r.supplyLocationId || "");
    matrix.push(line);
  }
  const totalLine: (string | number)[] = [
    "جمع کل",
    "",
    "",
    "",
    "",
    "",
    report.totalMoney || 0,
  ];
  if (multi) totalLine.splice(1, 0, "");
  matrix.push(totalLine);
  matrix.push([]);
  matrix.push(["خلاصه محل تأمین"]);
  matrix.push([
    "ردیف",
    "محل تأمین",
    "نوع سرپرستی",
    "تعداد",
    "مبلغ هر نفر",
    "جمع مبلغ",
  ]);
  sections.forEach((s, i) => {
    matrix.push([
      i + 1,
      s.supplyLocationId,
      SUPPLY_SHORT_FA[s.supplyLocationId] || s.title,
      s.totalCount,
      s.perPersonMoney === undefined
        ? "—"
        : s.perPersonMoney === null
          ? "متغیر"
          : s.perPersonMoney,
      s.totalMoney,
    ]);
  });
  matrix.push([
    "جمع کل",
    "",
    "",
    report.totalCount,
    "",
    report.totalMoney || 0,
  ]);
  return matrix;
}

const PERSON_REPORT_NUMBER_FORMAT = "#,##0";

function formatPersonReportSheet(sheet: XLSX.WorkSheet) {
  const ref = sheet["!ref"];
  if (!ref) return;
  const range = XLSX.utils.decode_range(ref);
  for (let r = range.s.r; r <= range.e.r; r++) {
    for (let c = range.s.c; c <= range.e.c; c++) {
      const addr = XLSX.utils.encode_cell({ r, c });
      const cell = sheet[addr] as XLSX.CellObject | undefined;
      if (!cell || cell.t !== "n" || typeof cell.v !== "number") continue;
      cell.z = PERSON_REPORT_NUMBER_FORMAT;
      cell.w = XLSX.SSF.format(PERSON_REPORT_NUMBER_FORMAT, cell.v);
    }
  }
  sheet["!cols"] = [
    { wch: 12 },
    { wch: 16 },
    { wch: 22 },
    { wch: 22 },
    { wch: 22 },
    { wch: 28 },
    { wch: 20 },
    { wch: 20 },
  ];
}

export async function buildMostamariPersonReportXlsx(
  trId: number,
  opts?: {
    typeIds?: MostamariTypeId[];
    supplyLocationIds?: number[];
    allSupplies?: boolean;
    preferDraft?: boolean;
    rowOffset?: number;
    rowLimit?: number;
  },
): Promise<Buffer> {
  const full = await buildMostamariPersonReport(trId, opts);
  if (!full?.sections?.length && !full?.rows?.length) {
    if (opts?.rowLimit && opts.rowLimit > 0) {
      const book = XLSX.utils.book_new();
      const sheet = XLSX.utils.aoa_to_sheet([["این پارتیشن ردیفی ندارد"]]);
      XLSX.utils.book_append_sheet(book, sheet, "فرم گزارش");
      const out = XLSX.write(book, {
        type: "buffer",
        bookType: "xlsx",
        compression: true,
      });
      return Buffer.isBuffer(out) ? out : Buffer.from(out as ArrayBuffer);
    }
    throw new Error(
      opts?.allSupplies
        ? "فرم گزارش برای این تراکنش ردیف پرداخت ندارد"
        : "فرم گزارش فقط برای محل‌های تأمین ۵۱ / ۵۲ / ۵۳ (نگهداری فرزندان) است — یا هنوز محاسبه نشده",
    );
  }
  const book = XLSX.utils.book_new();
  const matrix = mostamariPersonReportMatrix(full!);
  const sheet = XLSX.utils.aoa_to_sheet(matrix);
  formatPersonReportSheet(sheet);
  XLSX.utils.book_append_sheet(book, sheet, "فرم گزارش");
  const out = XLSX.write(book, {
    type: "buffer",
    bookType: "xlsx",
    compression: true,
  });
  return Buffer.isBuffer(out) ? out : Buffer.from(out as ArrayBuffer);
}

export function mostamariPersonReportFilename(
  trId: number,
  part?: { part: number; parts: number },
) {
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const suffix =
    part && part.parts > 1
      ? `-par${String(part.part).padStart(2, "0")}`
      : "";
  return `mostamari-person-report-${trId}-${stamp}${suffix}.xlsx`;
}
