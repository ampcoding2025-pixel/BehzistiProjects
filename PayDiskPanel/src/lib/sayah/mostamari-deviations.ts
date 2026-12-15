import { getReadPool, sql } from "@/lib/db/pool";
import { resolveMostamariPayTable } from "@/lib/lab/calc-draft";
import {
  parseSayahNidMode,
  type SayahNidMode,
} from "@/lib/sayah/candidates";
import {
  customerHasShebaIdBatch,
  normalizeNationalId,
  normalizeShebaId,
  type SayahMatchRequest,
} from "@/lib/sayah/tatbigh";
import type {
  YaraneShebaDeviationFilters,
  YaraneShebaDeviationRow,
} from "@/lib/sayah/yarane-deviations";

export type TxnReportFamily = "mostamari" | "yarane";

/** Detect whether trId is مستمری (PayedTransaction) or یارانه (MakeOver). */
export async function resolveTxnReportFamily(
  trId: number,
): Promise<TxnReportFamily | null> {
  if (!Number.isFinite(trId) || trId <= 0) return null;
  const pool = await getReadPool();
  const req = pool.request();
  req.input("id", sql.Int, trId);
  const rs = await req.query(`
    SELECT
      CASE WHEN EXISTS (
        SELECT 1 FROM dbo.PayedTransaction WITH (NOLOCK) WHERE Id = @id
      ) THEN 1 ELSE 0 END AS isMostamari,
      CASE WHEN EXISTS (
        SELECT 1 FROM dbo.MakeOverTransactions WITH (NOLOCK) WHERE Id = @id
      ) THEN 1 ELSE 0 END AS isYarane
  `);
  const row = rs.recordset[0] || {};
  if (Number(row.isMostamari) === 1) return "mostamari";
  if (Number(row.isYarane) === 1) return "yarane";
  // Fallback: pay rows without header (rare)
  const pay = await pool.request().input("id", sql.Int, trId).query(`
    SELECT TOP 1 1 AS x FROM dbo.PayedContinusPayment WITH (NOLOCK)
    WHERE TransactionId = @id
  `);
  if (pay.recordset[0]) return "mostamari";
  const mo = await pool.request().input("id", sql.Int, trId).query(`
    SELECT TOP 1 1 AS x FROM dbo.PayedMakeOvers WITH (NOLOCK)
    WHERE TransactionId = @id
  `);
  if (mo.recordset[0]) return "yarane";
  return null;
}

type PayProbe = {
  personId: number;
  firstName: string;
  lastName: string;
  personNid: string;
  ownerNid: string;
  accountNumber: string;
  sheba: string;
};

function rowMatchesTextFilters(
  row: YaraneShebaDeviationRow,
  filters?: YaraneShebaDeviationFilters,
): boolean {
  if (!filters) return true;
  const checks: Array<[keyof YaraneShebaDeviationFilters, string]> = [
    ["FirstName", row.FirstName],
    ["LastName", row.LastName],
    ["NID", row.NID],
    ["Center", row.Center],
    ["Province", row.Province || ""],
    ["Account", row.Account],
    ["NationalId", row.NationalId],
    ["ibn", row.ibn],
    ["sayahDeviation", row.sayahDeviation],
  ];
  for (const [key, val] of checks) {
    const needle = String(filters[key] || "")
      .trim()
      .toLowerCase();
    if (!needle) continue;
    if (!String(val || "").toLowerCase().includes(needle)) return false;
  }
  return true;
}

async function loadMostamariPayProbes(
  trId: number,
  limit: number,
): Promise<{ probes: PayProbe[]; totalEligible: number }> {
  const pool = await getReadPool();
  const payTable = await resolveMostamariPayTable(trId);
  const top = Math.min(500, Math.max(1, Math.floor(limit) || 40));

  const countReq = pool.request();
  countReq.timeout = 30_000;
  countReq.input("id", sql.Int, trId);
  const countRs = await countReq.query(`
    SELECT COUNT_BIG(*) AS cnt
    FROM ${payTable} AS pay WITH (NOLOCK)
    WHERE pay.TransactionId = @id
  `);
  const totalEligible = Number(countRs.recordset[0]?.cnt || 0);

  const req = pool.request();
  req.timeout = 60_000;
  req.input("id", sql.Int, trId);
  const rs = await req.query(`
    SELECT TOP (${top})
      p.ID AS PersonId,
      LTRIM(RTRIM(p.NID)) AS PersonNID,
      LTRIM(RTRIM(cp.ReceiverNID)) AS ReceiverNID,
      LTRIM(RTRIM(i.ReceiverNID)) AS IbnReceiverNID,
      LTRIM(RTRIM(i.NationalCode)) AS IbnNationalCode,
      LTRIM(RTRIM(p.FirstName)) AS FirstName,
      LTRIM(RTRIM(p.LastName)) AS LastName,
      LTRIM(RTRIM(pay.AccountNumber)) AS AccountNumber,
      LTRIM(RTRIM(i.ShebaNumber)) AS ibn
    FROM ${payTable} AS pay WITH (NOLOCK)
    INNER JOIN dbo.Person AS p WITH (NOLOCK) ON pay.PersonId = p.ID
    LEFT JOIN dbo.ContinusPayment AS cp WITH (NOLOCK)
      ON cp.PersonId = pay.PersonId
     AND cp.ContinusPaymentSupplyLocationId = pay.SupplyLocationId
    INNER JOIN dbo.IBN_AccountNumber_Calculate AS i WITH (NOLOCK)
      ON i.AccountNumber = pay.AccountNumber
    WHERE pay.TransactionId = @id
      AND i.ShebaNumber IS NOT NULL
      AND LTRIM(RTRIM(i.ShebaNumber)) <> N''
      AND LOWER(LTRIM(RTRIM(i.ShebaNumber))) <> N'null'
    ORDER BY pay.Id DESC
  `);

  const probes: PayProbe[] = [];
  for (const row of rs.recordset as Record<string, unknown>[]) {
    const personNid = String(row.PersonNID || "").trim();
    const ownerRaw =
      String(row.ReceiverNID || "").trim() ||
      String(row.IbnReceiverNID || "").trim() ||
      String(row.IbnNationalCode || "").trim() ||
      personNid;
    const sheba = normalizeShebaId(String(row.ibn || ""));
    if (!sheba) continue;
    probes.push({
      personId: Number(row.PersonId || 0),
      firstName: String(row.FirstName || ""),
      lastName: String(row.LastName || ""),
      personNid,
      ownerNid: ownerRaw,
      accountNumber: String(row.AccountNumber || ""),
      sheba,
    });
  }
  return { probes, totalEligible };
}

/**
 * مستمری report: sample pay rows → Sayah → rows with mismatch/error (same shape as یارانه report).
 */
export async function labMostamariShebaDeviations(
  trId: number,
  opts?: {
    page?: number;
    pageSize?: number;
    sayahLimit?: number;
    refreshSayah?: boolean;
    filters?: YaraneShebaDeviationFilters;
    onlySayahMismatch?: boolean;
    nidMode?: SayahNidMode | string;
  },
) {
  const started = Date.now();
  const page = Math.max(1, Math.floor(opts?.page || 1));
  const pageSize = Math.min(100, Math.max(1, Math.floor(opts?.pageSize || 15)));
  const sayahLimit = Math.min(
    500,
    Math.max(1, Math.floor(opts?.sayahLimit || 80)),
  );
  const nidMode = parseSayahNidMode(opts?.nidMode);
  const onlySayah = !!opts?.onlySayahMismatch;

  const { probes, totalEligible } = await loadMostamariPayProbes(
    trId,
    sayahLimit,
  );

  if (probes.length === 0) {
    return {
      ok: true as const,
      family: "mostamari" as const,
      trId,
      page: 1,
      pageSize,
      total: 0,
      totalPages: 1,
      missingCount: 0,
      invalidFormatCount: 0,
      fixedIrCount: 0,
      centersWithSheba: 0,
      sayahChecked: 0,
      sayahMatchCount: 0,
      sayahMismatchCount: 0,
      sayahErrorCount: 0,
      fromCache: false,
      columns: [
        "FirstName",
        "LastName",
        "NID",
        "Center",
        "Account",
        "NationalId",
        "ibn",
        "sayahDeviation",
      ],
      rows: [] as YaraneShebaDeviationRow[],
      ms: Date.now() - started,
      message:
        totalEligible === 0
          ? `تراکنش مستمری #${trId}: ردیف پرداختی یافت نشد`
          : `تراکنش مستمری #${trId}: ردیف با شبا قابل ارسال به سیاح در نمونه نبود (واجد شرایط تقریبی: ${totalEligible.toLocaleString("fa-IR")})`,
    };
  }

  const items: Array<SayahMatchRequest & { id: string | number }> =
    probes.map((p, idx) => {
      const nidRaw = nidMode === "madadjo" ? p.personNid : p.ownerNid;
      const nationalId = normalizeNationalId(nidRaw) || nidRaw;
      return {
        id: `mst-${trId}-${p.personId}-${idx}`,
        accountOwnerType: "1" as const,
        nationalId,
        legalId: "0",
        shebaId: p.sheba,
      };
    });

  const batch = await customerHasShebaIdBatch(items, {
    limit: items.length,
    delayMs: 40,
    concurrency: 4,
    timeoutMs: 25_000,
  });

  const byId = new Map(batch.rows.map((r) => [String(r.id), r]));
  const deviationRows: YaraneShebaDeviationRow[] = [];

  for (let i = 0; i < probes.length; i++) {
    const p = probes[i]!;
    const item = items[i]!;
    const hit = byId.get(String(item.id));
    const result = hit?.result;
    if (!result) continue;

    const isMismatch = result.matched === false;
    const isError = result.hasError || result.matched == null || !result.ok;
    if (onlySayah) {
      if (!isMismatch && !isError) continue;
    } else if (!isMismatch && !isError) {
      continue;
    }

    const nidShown =
      normalizeNationalId(
        nidMode === "madadjo" ? p.personNid : p.ownerNid,
      ) || (nidMode === "madadjo" ? p.personNid : p.ownerNid);

    const row: YaraneShebaDeviationRow = {
      FirstName: p.firstName,
      LastName: p.lastName,
      NID: nidShown,
      Center: "—",
      Province: "",
      Account: p.accountNumber,
      NationalId: nidShown,
      ibn: p.sheba,
      IsPersonal: "1",
      sayahDeviation:
        result.message ||
        (isMismatch ? "عدم تطبیق سیاح" : "خطای سیاح"),
      TransactionId: String(trId),
    };
    if (!rowMatchesTextFilters(row, opts?.filters)) continue;
    deviationRows.push(row);
  }

  const total = deviationRows.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize) || 1);
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * pageSize;
  const rows = deviationRows.slice(start, start + pageSize);

  const nidLabel =
    nidMode === "madadjo" ? "کد ملی مددجو" : "کد ملی صاحب حساب";

  return {
    ok: true as const,
    family: "mostamari" as const,
    trId,
    page: safePage,
    pageSize,
    total,
    totalPages,
    missingCount: 0,
    invalidFormatCount: 0,
    fixedIrCount: 0,
    centersWithSheba: probes.length,
    sayahChecked: batch.checked,
    sayahMatchCount: batch.matchCount,
    sayahMismatchCount: batch.mismatchCount,
    sayahErrorCount: batch.errorCount,
    fromCache: false,
    columns: [
      "FirstName",
      "LastName",
      "NID",
      "Center",
      "Account",
      "NationalId",
      "ibn",
      "sayahDeviation",
    ],
    rows,
    ms: Date.now() - started,
    message:
      total === 0
        ? `مستمری #${trId}: مغایرت سیاح در نمونه ${batch.checked.toLocaleString("fa-IR")} ردیف (${nidLabel}) یافت نشد · تطبیق: ${batch.matchCount.toLocaleString("fa-IR")}`
        : `مستمری #${trId}: ${total.toLocaleString("fa-IR")} مغایرت/خطا سیاح از ${batch.checked.toLocaleString("fa-IR")} بررسی‌شده (${nidLabel}) · عدم تطبیق: ${batch.mismatchCount.toLocaleString("fa-IR")} · خطا: ${batch.errorCount.toLocaleString("fa-IR")}`,
  };
}
