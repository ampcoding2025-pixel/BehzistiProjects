/**
 * Yarane «فرم گزارش» — person rows with province, name, NID, sheba, and amount.
 */
import * as XLSX from "xlsx";
import { getReadPool, sql } from "@/lib/db/pool";
import { resolveYaranePayTable } from "@/lib/lab/calc-draft";
import { formatJalaliMonthTitleFa } from "@/lib/format";
import { yaraneShebaSql } from "@/lib/lab/yarane-export";

export async function countYaranePersonReportRows(trId: number): Promise<number> {
  if (!Number.isFinite(trId) || trId <= 0) return 0;
  const { moveSupply2MultiSupplyPersons, yaraneSupply2OverlapExcludeSql } =
    await import("@/lib/lab/persons-with-multiple-supply-id");
  await moveSupply2MultiSupplyPersons(trId);
  const payTable = await resolveYaranePayTable(trId);
  const overlapPred = await yaraneSupply2OverlapExcludeSql(payTable, "p");
  const { mohebReturnDraftFilter } = await import("@/lib/lab/moheb-return");
  const mohebPred = await mohebReturnDraftFilter("yarane", payTable, "p");
  const pool = await getReadPool();
  const rs = await pool.request().input("id", sql.Int, trId).query(`
    SELECT COUNT_BIG(*) AS cnt
    FROM ${payTable} AS p WITH (NOLOCK)
    INNER JOIN dbo.Person AS per WITH (NOLOCK) ON per.ID = p.PersonId
    INNER JOIN dbo.Center AS cntr WITH (NOLOCK) ON cntr.CenterId = p.CenterId
    INNER JOIN dbo.City AS cit WITH (NOLOCK) ON cit.CityId = cntr.CityID
    INNER JOIN dbo.Province AS pr WITH (NOLOCK) ON pr.ProvinceId = cit.ProvinceId
    WHERE p.TransactionId = @id
      ${mohebPred}
      ${overlapPred}
  `);
  return Number(rs.recordset[0]?.cnt || 0);
}

export async function buildYaranePersonReportXlsx(
  trId: number,
  window?: { offset: number; limit: number } | null,
): Promise<Buffer> {
  if (!Number.isFinite(trId) || trId <= 0) {
    throw new Error("TransactionId نامعتبر");
  }
  const { moveSupply2MultiSupplyPersons, yaraneSupply2OverlapExcludeSql } =
    await import("@/lib/lab/persons-with-multiple-supply-id");
  await moveSupply2MultiSupplyPersons(trId);
  const payTable = await resolveYaranePayTable(trId);
  const overlapPred = await yaraneSupply2OverlapExcludeSql(payTable, "p");
  const pool = await getReadPool();
  const hdr = await pool.request().input("id", sql.Int, trId).query(`
    SELECT Date FROM dbo.MakeOverTransactions WITH (NOLOCK) WHERE Id = @id
  `);
  if (!hdr.recordset[0]) {
    throw new Error("تراکنش یارانه پیدا نشد");
  }
  const dateRaw = hdr.recordset[0].Date;
  let dateIso = "";
  if (dateRaw instanceof Date) {
    const y = dateRaw.getUTCFullYear();
    const m = String(dateRaw.getUTCMonth() + 1).padStart(2, "0");
    const d = String(dateRaw.getUTCDate()).padStart(2, "0");
    dateIso = `${y}-${m}-${d}`;
  } else if (dateRaw != null) {
    dateIso = String(dateRaw).slice(0, 10);
  }
  const monthLabel = formatJalaliMonthTitleFa(dateIso || new Date().toISOString());

  const { mohebReturnDraftFilter } = await import("@/lib/lab/moheb-return");
  const mohebPred = await mohebReturnDraftFilter("yarane", payTable, "p");
  const shebaExpr = yaraneShebaSql().replace(/Center\./g, "cntr.");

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
      LTRIM(RTRIM(ISNULL(pr.ProvinceTitle, N''))) AS Province,
      LTRIM(RTRIM(ISNULL(per.FirstName, N''))) AS FirstName,
      LTRIM(RTRIM(ISNULL(per.LastName, N''))) AS LastName,
      LTRIM(RTRIM(ISNULL(per.NID, N''))) AS NID,
      ${shebaExpr} AS Sheba,
      CONVERT(bigint, ISNULL(p.UniverseSubsidy, 0)) AS Money
    FROM ${payTable} AS p WITH (NOLOCK)
    INNER JOIN dbo.Person AS per WITH (NOLOCK) ON per.ID = p.PersonId
    INNER JOIN dbo.Center AS cntr WITH (NOLOCK) ON cntr.CenterId = p.CenterId
    INNER JOIN dbo.City AS cit WITH (NOLOCK) ON cit.CityId = cntr.CityID
    INNER JOIN dbo.Province AS pr WITH (NOLOCK) ON pr.ProvinceId = cit.ProvinceId
    WHERE p.TransactionId = @id
      ${mohebPred}
      ${overlapPred}
    ORDER BY pr.ProvinceTitle, per.LastName, per.FirstName, p.Id
    ${windowed ? "OFFSET @rowOffset ROWS FETCH NEXT @rowLimit ROWS ONLY" : ""}
  `);

  const rows = rs.recordset as Array<{
    Province: string;
    FirstName: string;
    LastName: string;
    NID: string;
    Sheba: string;
    Money: number;
  }>;
  if (!rows.length && !windowed) {
    throw new Error("فرم گزارش برای این تراکنش ردیف پرداخت ندارد");
  }

  const matrix: (string | number)[][] = [];
  matrix.push([`فرم گزارش یارانه ${monthLabel}`]);
  matrix.push([
    "ردیف",
    "استان",
    "نام",
    "نام خانوادگی",
    "کد ملی",
    "شبای محاسبه شده",
    "مبلغ پرداختی",
  ]);
  let total = 0;
  const rowBase = windowed ? Math.max(0, window!.offset) : 0;
  rows.forEach((r, i) => {
    const money = Number(r.Money) || 0;
    total += money;
    matrix.push([
      rowBase + i + 1,
      String(r.Province || ""),
      String(r.FirstName || ""),
      String(r.LastName || ""),
      String(r.NID || ""),
      String(r.Sheba || ""),
      money,
    ]);
  });
  matrix.push(["جمع کل", "", "", "", "", "", total]);

  const book = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet(matrix);
  XLSX.utils.book_append_sheet(book, sheet, "فرم گزارش");
  const out = XLSX.write(book, {
    type: "buffer",
    bookType: "xlsx",
    compression: true,
  });
  return Buffer.isBuffer(out) ? out : Buffer.from(out as ArrayBuffer);
}

export function yaranePersonReportFilename(
  trId: number,
  part?: { part: number; parts: number },
) {
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const suffix =
    part && part.parts > 1
      ? `-par${String(part.part).padStart(2, "0")}`
      : "";
  return `yarane-person-report-${trId}-${stamp}${suffix}.xlsx`;
}
