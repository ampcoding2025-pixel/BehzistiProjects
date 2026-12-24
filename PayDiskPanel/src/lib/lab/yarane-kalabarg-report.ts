import * as XLSX from "xlsx";
import { getReadPool, sql } from "@/lib/db/pool";
import { resolveYaranePayTable } from "@/lib/lab/calc-draft";
import {
  downloadNid,
  downloadSheba,
} from "@/lib/sayah/sheba-preprocess";
import { loadShebaDownloadFixes } from "@/lib/sayah/sheba-review-store";
import {
  yaraneIbnScopeSql,
  yaraneNationScopeSql,
  yaraneShebaSql,
  type YaraneExportWindow,
} from "@/lib/lab/yarane-export";
import type {
  YaraneExportIbnScope,
  YaraneExportNationScope,
} from "@/lib/yarane/export-formats";

type KalabargRow = {
  FirstName: string | null;
  LastName: string | null;
  NID: string | null;
  Province: string | null;
  City: string | null;
  Center: string | null;
  CenterNationalId: string | null;
  CenterIsPersonal: number | string | null;
  Sheba: string | null;
  OwnerFirstName: string | null;
  OwnerLastName: string | null;
  OwnerNID: string | null;
  OwnerPhone: string | null;
  CenterId: number | string;
};

const KALABARG_HEADERS = [
  "نام",
  "نام خانوادگی",
  "کدملی",
  "استان",
  "شهرستان",
  "نام خانه",
  "شناسه ملی",
  "شبا",
  "نام صاحب امتیاز",
  "نام خانوادکی صاحب امتیاز",
  "کدملیصاحبامتیاز",
  "تلفن صاحب امتیاز",
] as const;

export async function buildYaraneKalabargXlsx(
  trId: number,
  ibnScope: YaraneExportIbnScope,
  nationScope: YaraneExportNationScope,
  opts?: {
    payTable?: "dbo.PayedMakeOvers" | "dbo.PayedMakeOvers_Draft";
    window?: YaraneExportWindow | null;
  },
): Promise<Buffer> {
  if (!Number.isFinite(trId) || trId <= 0) {
    throw new Error("TransactionId نامعتبر");
  }
  const payTable =
    opts?.payTable === "dbo.PayedMakeOvers_Draft"
      ? "dbo.PayedMakeOvers_Draft"
      : opts?.payTable === "dbo.PayedMakeOvers"
        ? "dbo.PayedMakeOvers"
        : await resolveYaranePayTable(trId);
  const scopePred = yaraneIbnScopeSql(ibnScope).replace(/Center\./g, "cntr.");
  const nationPred = yaraneNationScopeSql(nationScope).replace(
    /Person\./g,
    "per.",
  );
  const { mohebReturnDraftFilter } = await import("@/lib/lab/moheb-return");
  const mohebPred = await mohebReturnDraftFilter("yarane", payTable, "p");
  const { yaraneSupply2OverlapExcludeSql } = await import(
    "@/lib/lab/persons-with-multiple-supply-id"
  );
  const overlapPred = await yaraneSupply2OverlapExcludeSql(payTable, "p");
  const pool = await getReadPool();
  const req = pool.request();
  req.timeout = 180_000;
  req.input("id", sql.Int, trId);
  const shebaExpr = yaraneShebaSql().replace(/Center\./g, "cntr.");
  const windowed = !!opts?.window && opts.window.limit > 0;
  if (windowed) {
    req.input("rowOffset", sql.Int, Math.max(0, opts!.window!.offset));
    req.input("rowLimit", sql.Int, opts!.window!.limit);
  }
  const rs = await req.query(`
    SELECT
      per.FirstName AS FirstName,
      per.LastName AS LastName,
      LTRIM(RTRIM(ISNULL(per.NID, N''))) AS NID,
      pr.ProvinceTitle AS Province,
      cit.CityTitle AS City,
      cntr.CenterTitle AS Center,
      LTRIM(RTRIM(ISNULL(cntr.NationalId, N''))) AS CenterNationalId,
      ISNULL(cntr.IsPersonal, 0) AS CenterIsPersonal,
      ${shebaExpr} AS Sheba,
      owner.FirstName AS OwnerFirstName,
      owner.LastName AS OwnerLastName,
      owner.NID AS OwnerNID,
      owner.Phone AS OwnerPhone,
      cntr.CenterId AS CenterId
    FROM ${payTable} AS p WITH (NOLOCK)
    INNER JOIN dbo.Person AS per WITH (NOLOCK) ON per.ID = p.PersonId
    INNER JOIN dbo.Center AS cntr WITH (NOLOCK) ON cntr.CenterId = p.CenterId
    INNER JOIN dbo.City AS cit WITH (NOLOCK) ON cit.CityId = cntr.CityID
    INNER JOIN dbo.Province AS pr WITH (NOLOCK) ON pr.ProvinceId = cit.ProvinceId
    OUTER APPLY (
      SELECT TOP (1)
        LTRIM(RTRIM(ISNULL(ownerPerson.FirstName, N''))) AS FirstName,
        LTRIM(RTRIM(ISNULL(ownerPerson.LastName, N''))) AS LastName,
        LTRIM(RTRIM(ISNULL(ownerPerson.NID, N''))) AS NID,
        COALESCE(
          NULLIF(LTRIM(RTRIM(ISNULL(ownerPerson.Telephone, N''))), N''),
          NULLIF(LTRIM(RTRIM(ISNULL(ownerPerson.Cellphone, N''))), N''),
          N''
        ) AS Phone
      FROM dbo.Staffs AS ownerStaff WITH (NOLOCK)
      INNER JOIN dbo.CenterJob AS ownerJob WITH (NOLOCK)
        ON ownerJob.CenterJobId = ownerStaff.Job_CenterJobId
      INNER JOIN dbo.StaffIdentifications AS ownerPerson WITH (NOLOCK)
        ON ownerPerson.ID = ownerStaff.Identification_ID
      WHERE ownerStaff.Center_CenterId = cntr.CenterId
        AND ownerJob.CenterJobTitle = N'صاحب امتیاز'
      ORDER BY
        ownerStaff.StartDate DESC,
        ownerStaff.AcceptanceDateTime DESC,
        ownerStaff.Id DESC
    ) AS owner
    WHERE p.TransactionId = @id
      ${scopePred}
      ${nationPred}
      ${mohebPred}
      ${overlapPred}
    ORDER BY pr.ProvinceTitle, cit.CityTitle, cntr.CenterTitle, p.Id
    ${windowed ? "OFFSET @rowOffset ROWS FETCH NEXT @rowLimit ROWS ONLY" : ""}
  `);
  const rows = rs.recordset as KalabargRow[];
  const fixes = await loadShebaDownloadFixes(trId, "yarane");
  const matrix: string[][] = [Array.from(KALABARG_HEADERS)];
  for (const row of rows) {
    const centerId = String(row.CenterId ?? "");
    const fix = fixes.get(centerId);
    const correctedNid =
      fix?.nid ||
      downloadNid(row.CenterNationalId, Number(row.CenterIsPersonal) === 1);
    const savedSheba =
      fix?.sheba && /^IR\d{24}$/.test(fix.sheba) ? fix.sheba : "";
    const sheba = savedSheba || downloadSheba(row.Sheba);
    matrix.push([
      String(row.FirstName || "").trim(),
      String(row.LastName || "").trim(),
      String(row.NID || "").trim(),
      String(row.Province || "").trim(),
      String(row.City || "").trim(),
      String(row.Center || "").trim(),
      correctedNid,
      sheba,
      String(row.OwnerFirstName || "").trim(),
      String(row.OwnerLastName || "").trim(),
      String(row.OwnerNID || "").trim(),
      String(row.OwnerPhone || "").trim(),
    ]);
  }

  const book = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet(matrix);
  sheet["!cols"] = [
    { wch: 20 },
    { wch: 24 },
    { wch: 18 },
    { wch: 20 },
    { wch: 22 },
    { wch: 36 },
    { wch: 18 },
    { wch: 30 },
    { wch: 24 },
    { wch: 30 },
    { wch: 22 },
    { wch: 24 },
  ];
  if (rows.length) {
    sheet["!autofilter"] = { ref: `A1:L${rows.length + 1}` };
  }
  XLSX.utils.book_append_sheet(book, sheet, "کالابرگ");
  const out = XLSX.write(book, {
    type: "buffer",
    bookType: "xlsx",
    compression: true,
  });
  return Buffer.isBuffer(out) ? out : Buffer.from(out as ArrayBuffer);
}

export function yaraneKalabargFilename(
  trId: number,
  ibnScope: YaraneExportIbnScope,
  part?: { part: number; parts: number },
) {
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const scopeSuffix = ibnScope === "all" ? "all" : ibnScope;
  const partSuffix =
    part && part.parts > 1
      ? `-part${String(part.part).padStart(2, "0")}`
      : "";
  return `yarane-kalabarg-${trId}-${scopeSuffix}-${stamp}${partSuffix}.xlsx`;
}
