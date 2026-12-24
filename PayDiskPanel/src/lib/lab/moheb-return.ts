/**
 * سامانه محب — upload the Moheb error Excel, label matched draft rows
 * «برگشتی از محب», and keep those rows out of the live pay table on approve.
 *
 * Labels live on the draft pay row (MohebReturn). App DB is only a fallback
 * when ALTER on the draft table is refused.
 */
import * as XLSX from "xlsx";
import { targetAllowsWrites } from "@/lib/db/config";
import { getDbTarget, getReadPool, getWritePool, sql } from "@/lib/db/pool";
import {
  mostamariDraftHasRows,
  mostamariLiveHasRows,
  yaraneDraftHasRows,
  yaraneLiveHasRows,
} from "@/lib/lab/calc-draft";
import {
  mostamariNotPaidColumnsPresent,
  sqlIsPayable,
} from "@/lib/lab/pay-not-paid";
import type {
  MostamariExportIbnScope,
  MostamariExportNationScope,
} from "@/lib/mostamari/export-formats";
import {
  loadSavedShebaReview,
  loadShebaDownloadFixes,
  loadShebaReviewMarks,
} from "@/lib/sayah/sheba-review-store";

export const MOHEB_RETURN_LABEL = "برگشتی از محب";
export const MOHEB_RETURN_COL = "MohebReturn";
export const MOHEB_RETURN_LABEL_COL = "MohebReturnLabel";

export type MohebFamily = "mostamari" | "yarane";

export type MohebReturnViewRow = {
  rowNo: number;
  returnId: number | null;
  /** شماره سطر in the Moheb diskette / error file (1-based data row). */
  disketteRow: number | null;
  fileRow: number | null;
  partNo: number | null;
  partRow: number | null;
  partSize: number | null;
  payRowId: number | null;
  firstName: string;
  lastName: string;
  nid: string;
  sheba: string;
  account: string;
  money: number | null;
  supplyOrCenter: string;
  errorText: string;
  matched: boolean;
  label: string;
  decisionStatus: "pending" | "approved" | "removed";
  decisionBy: string;
  resolveStatus?: string;
  resolveNote?: string;
  centerId?: string;
  province?: string;
  tel?: string;
  address?: string;
  email?: string;
  /** پیش‌پردازش / سیاح, when this center was saved in those steps. */
  reviewStep?: string;
};

export type MohebPaySummary = {
  unresolvedCount: number;
  unresolvedMoney: number;
  excludedRows: number;
  excludedMoney: number;
  payableRows: number;
  payableMoney: number;
  /** Pay amount of resolved Sayah mismatches that did not come back from Moheb. */
  sayahFixedPayableMoney: number;
  sayahFixedCenters: number;
  sayahPrevented: number;
  sayahPotential: number;
  sayahReduction: number;
};

export type MohebReturnState = {
  ok: true;
  family: MohebFamily;
  trId: number;
  draft: boolean;
  labeledCount: number;
  rows: MohebReturnViewRow[];
  message: string;
  /** Matched returns that are still in the main pay table. */
  livePending?: number;
  paySummary?: MohebPaySummary;
};

const MOSTAMARI_DRAFT = "dbo.PayedContinusPayment_Draft";
const MOSTAMARI_LIVE = "dbo.PayedContinusPayment";
const YARANE_DRAFT = "dbo.PayedMakeOvers_Draft";
const YARANE_LIVE = "dbo.PayedMakeOvers";
const RETURN_TABLE = "dbo.PayedMohebReturn";

/** Yarane destination sheba is the center sheba: standard Account, else IBN, else the pay-row copy. */
const YARANE_SHEBA_SQL = `LTRIM(RTRIM(CASE
  WHEN NULLIF(NULLIF(LTRIM(RTRIM(cntr.Account)), N''), N'null') LIKE N'IR%'
   AND LEN(NULLIF(NULLIF(LTRIM(RTRIM(cntr.Account)), N''), N'null')) = 26
    THEN NULLIF(NULLIF(LTRIM(RTRIM(cntr.Account)), N''), N'null')
  WHEN NULLIF(NULLIF(LTRIM(RTRIM(cntr.IBN)), N''), N'null') LIKE N'IR%'
   AND LEN(NULLIF(NULLIF(LTRIM(RTRIM(cntr.IBN)), N''), N'null')) = 26
    THEN NULLIF(NULLIF(LTRIM(RTRIM(cntr.IBN)), N''), N'null')
  ELSE COALESCE(
    NULLIF(NULLIF(LTRIM(RTRIM(cntr.Account)), N''), N'null'),
    NULLIF(NULLIF(LTRIM(RTRIM(cntr.IBN)), N''), N'null'),
    NULLIF(NULLIF(LTRIM(RTRIM(p.CenterAccount)), N''), N'null'),
    N''
  )
END))`;

function draftTable(family: MohebFamily) {
  return family === "mostamari" ? MOSTAMARI_DRAFT : YARANE_DRAFT;
}

async function yaraneDraftHasAnyRows(trId: number): Promise<boolean> {
  if (await yaraneDraftHasRows(trId)) return true;
  try {
    const pool = await getReadPool();
    const rs = await pool
      .request()
      .input("id", sql.Int, trId)
      .query(`
        SELECT CASE WHEN EXISTS (
          SELECT 1 FROM ${YARANE_DRAFT} WITH (NOLOCK) WHERE TransactionId = @id
        ) THEN 1 ELSE 0 END AS ok
      `);
    return Number(rs.recordset[0]?.ok) === 1;
  } catch {
    return false;
  }
}

/**
 * Moheb comparison always joins the draft diskette when draft rows exist.
 * The live table is used only when the draft is empty.
 */
async function resolveCompareTable(
  family: MohebFamily,
  trId: number,
): Promise<string> {
  if (family === "mostamari") {
    if (await mostamariDraftHasRows(trId, { force: true })) return MOSTAMARI_DRAFT;
    if (await mostamariLiveHasRows(trId)) return MOSTAMARI_LIVE;
    throw new Error("ردیفی در پیش‌نویس یا جدول اصلی این تراکنش نیست");
  }
  if (await yaraneDraftHasAnyRows(trId)) return YARANE_DRAFT;
  if (await yaraneLiveHasRows(trId)) return YARANE_LIVE;
  throw new Error("ردیفی در پیش‌نویس یا جدول اصلی یارانه نیست");
}

function digits(value: unknown): string {
  return String(value ?? "")
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/\D/g, "");
}

function nidKey(value: unknown): string {
  const d = digits(value);
  if (!d) return "";
  if (d.length >= 10) return d.slice(-10);
  return d.padStart(10, "0");
}

function latinDigits(value: unknown): string {
  return String(value ?? "")
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
}

/** Iranian IBAN, including when Moheb puts it inside the rejection sentence. */
function extractSheba(value: unknown): string {
  const raw = latinDigits(value).replace(/\s/g, "").toUpperCase();
  const embedded = raw.match(/IR\d{24}/);
  if (embedded) return embedded[0];
  const d = digits(raw);
  if (raw.startsWith("IR") && d.length >= 24) return `IR${d.slice(0, 24)}`;
  if (d.length === 24) return `IR${d}`;
  return "";
}

function shebaKey(value: unknown): string {
  const extracted = extractSheba(value);
  if (extracted) return extracted;
  return latinDigits(value).replace(/\s/g, "").toUpperCase();
}

function nidFromText(value: unknown): string {
  const text = latinDigits(value);
  const labeled = text.match(
    /(?:کد\s*\/\s*شناسه\s*ملی|کد\s*ملی|شناسه\s*ملی)\s*[:：]?\s*([0-9]{10,11})/,
  );
  if (labeled?.[1]) return nidKey(labeled[1]);
  return "";
}

/**
 * Moheb error workbook preprocess.
 * The official template keeps the header «شماره شبا مقصد», but some returns
 * write the rejection sentence in that cell instead of a bare IBAN.
 * Join key is always the extracted sheba.
 */
function shebaFromErrorRow(line: Array<string | number | null>, shebaIdx: number): string {
  if (shebaIdx >= 0) {
    const fromCol = extractSheba(line[shebaIdx]);
    if (fromCol) return fromCol;
  }
  for (const cell of line) {
    const found = extractSheba(cell);
    if (found) return found;
  }
  return "";
}

function nidFromErrorRow(
  line: Array<string | number | null>,
  nidIdx: number,
  shebaIdx: number,
): string {
  const nidCell = nidIdx >= 0 ? String(line[nidIdx] ?? "").trim() : "";
  const nidDigits = digits(nidCell);
  if (nidDigits.length >= 8 && nidDigits.length <= 11 && !/[\u0600-\u06FF]/.test(nidCell)) {
    return nidKey(nidCell);
  }
  return (
    nidFromText(nidCell) ||
    nidFromText(shebaIdx >= 0 ? line[shebaIdx] : "") ||
    line.map((cell) => nidFromText(cell)).find(Boolean) ||
    ""
  );
}

function moneyKey(value: unknown): number | null {
  if (value == null || value === "") return null;
  const normalized = String(value)
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/[,،\s]/g, "");
  const n = Number(normalized);
  return Number.isFinite(n) ? Math.round(n) : null;
}

function normHeader(value: unknown): string {
  return String(value ?? "")
    .replace(/[\u200c\u200d\u0640]/g, "")
    .replace(/[يى]/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function pickCol(headers: string[], aliases: string[]): number {
  const normalized = headers.map(normHeader);
  for (const alias of aliases) {
    const want = normHeader(alias);
    const exact = normalized.findIndex((h) => h === want);
    if (exact >= 0) return exact;
  }
  for (const alias of aliases) {
    const want = normHeader(alias);
    const partial = normalized.findIndex((h) => h.includes(want) && want.length >= 3);
    if (partial >= 0) return partial;
  }
  return -1;
}

async function mostamariShebaExpr(): Promise<string> {
  if (await columnExists("dbo.IBN_AccountNumber_Calculate", "ShebaNumber")) {
    return "LTRIM(RTRIM(ISNULL(i.ShebaNumber, N'')))";
  }
  if (await columnExists("dbo.IBN_AccountNumber_Calculate", "IBN")) {
    return "LTRIM(RTRIM(ISNULL(i.IBN, N'')))";
  }
  return "N''";
}

const columnExistsCache = new Map<string, boolean>();

async function columnExists(table: string, column: string): Promise<boolean> {
  const key = `${getDbTarget()}|${table}|${column}`;
  const cached = columnExistsCache.get(key);
  if (cached != null) return cached;
  const pool = await getReadPool();
  const bare = table.replace(/^dbo\./i, "");
  const rs = await pool
    .request()
    .input("tbl", sql.NVarChar, bare)
    .input("col", sql.NVarChar, column)
    .query(`
      SELECT CASE WHEN COL_LENGTH(N'dbo.' + @tbl, @col) IS NOT NULL THEN 1 ELSE 0 END AS ok
    `);
  const ok = Number(rs.recordset[0]?.ok) === 1;
  columnExistsCache.set(key, ok);
  return ok;
}

async function activeReturnFilter(alias: string): Promise<string> {
  return (await columnExists(RETURN_TABLE, "DecisionStatus"))
    ? `AND ISNULL(${alias}.DecisionStatus, N'pending') <> N'approved'`
    : "";
}

const ensured = new Set<string>();

/** Add MohebReturn columns on the draft table. Call only from the upload path. */
export async function ensureMohebReturnColumns(family: MohebFamily): Promise<boolean> {
  const table = draftTable(family);
  if (ensured.has(table)) return true;
  if (await columnExists(table, MOHEB_RETURN_COL)) {
    ensured.add(table);
    return true;
  }
  if (!targetAllowsWrites()) return false;
  try {
    const pool = await getWritePool();
    const req = pool.request();
    req.timeout = 120_000;
    await req.query(`
      IF COL_LENGTH(N'${table}', N'${MOHEB_RETURN_COL}') IS NULL
        ALTER TABLE ${table} ADD ${MOHEB_RETURN_COL} bit NOT NULL
          CONSTRAINT DF_${table.replace(/\W/g, "_")}_MohebReturn DEFAULT (0);
      IF COL_LENGTH(N'${table}', N'${MOHEB_RETURN_LABEL_COL}') IS NULL
        ALTER TABLE ${table} ADD ${MOHEB_RETURN_LABEL_COL} nvarchar(80) NULL;
    `);
    ensured.add(table);
    return true;
  } catch (err) {
    console.error("[moheb-return] draft ALTER failed", err);
    return false;
  }
}

export async function mohebReturnDraftFilter(
  family: MohebFamily,
  payTable: string,
  alias = "l",
): Promise<string> {
  if (!(await returnTableExists())) return "";
  const decisionFilter = await activeReturnFilter("mr");
  const draft = draftTable(family);
  if (payTable === draft || payTable.endsWith("_Draft")) {
    // یارانه دیسکت محب یک ردیف برای هر مرکز است؛ برگشتی همان مرکز همه افرادش را کنار می‌گذارد.
    if (family === "yarane") {
      return `AND NOT EXISTS (
    SELECT 1
    FROM ${RETURN_TABLE} AS mr WITH (NOLOCK)
    INNER JOIN ${draft} AS d WITH (NOLOCK)
      ON d.Id = mr.PayRowId AND d.TransactionId = mr.TransactionId
    WHERE mr.Family = N'yarane'
      AND mr.TransactionId = ${alias}.TransactionId
      AND mr.PayRowId IS NOT NULL
      AND mr.Matched = 1
      AND mr.SourceTable LIKE N'%[_]Draft'
      ${decisionFilter}
      AND d.CenterId = ${alias}.CenterId
  )`;
    }
    return `AND NOT EXISTS (
    SELECT 1 FROM ${RETURN_TABLE} AS mr WITH (NOLOCK)
    WHERE mr.Family = N'${family}'
      AND mr.TransactionId = ${alias}.TransactionId
      AND mr.PayRowId = ${alias}.Id
      AND mr.Matched = 1
      AND mr.SourceTable LIKE N'%[_]Draft'
      ${decisionFilter}
  )`;
  }

  const live = family === "mostamari" ? MOSTAMARI_LIVE : YARANE_LIVE;
  if (payTable !== live) return "";

  // Live rows no longer carry the draft Id. Match the saved return back
  // through the draft row so a diskette cannot pay a Moheb return that
  // is still sitting in the main table.
  const match =
    family === "mostamari"
      ? `d.PersonId = ${alias}.PersonId
      AND d.SupplyLocationId = ${alias}.SupplyLocationId
      AND LTRIM(RTRIM(ISNULL(${alias}.AccountNumber, N''))) = LTRIM(RTRIM(ISNULL(d.AccountNumber, N'')))
      AND ISNULL(${alias}.Money, 0) = ISNULL(d.Money, 0)`
      : `d.CenterId = ${alias}.CenterId`;
  const liveSourceMatch =
    family === "yarane"
      ? `EXISTS (
          SELECT 1
          FROM ${live} AS source WITH (NOLOCK)
          WHERE source.Id = mr.PayRowId
            AND source.TransactionId = mr.TransactionId
            AND source.CenterId = ${alias}.CenterId
        )`
      : `mr.PayRowId = ${alias}.Id`;

  return `AND NOT EXISTS (
    SELECT 1
    FROM ${RETURN_TABLE} AS mr WITH (NOLOCK)
    INNER JOIN ${draft} AS d WITH (NOLOCK)
      ON d.Id = mr.PayRowId AND d.TransactionId = mr.TransactionId
    WHERE mr.Family = N'${family}'
      AND mr.TransactionId = ${alias}.TransactionId
      AND mr.Matched = 1
      AND mr.PayRowId IS NOT NULL
      AND ${match}
      ${decisionFilter}
  )
  AND NOT EXISTS (
    SELECT 1
    FROM ${RETURN_TABLE} AS mr WITH (NOLOCK)
    WHERE mr.Family = N'${family}'
      AND mr.TransactionId = ${alias}.TransactionId
      AND mr.Matched = 1
      AND ${liveSourceMatch}
      AND mr.SourceTable = N'${live}'
      ${decisionFilter}
  )`;
}

/** Pay rows that an active Moheb return keeps out of payment. Starts from the saved returns. */
async function mohebExcludedPaySql(
  family: MohebFamily,
  payTable: string,
  alias = "p",
): Promise<string> {
  if (!(await returnTableExists())) return "AND 1 = 0";
  const decisionFilter = await activeReturnFilter("mr");
  const draft = draftTable(family);
  if (payTable === draft || payTable.endsWith("_Draft")) {
    if (family === "yarane") {
      return `AND ${alias}.CenterId IN (
    SELECT d.CenterId
    FROM ${RETURN_TABLE} AS mr WITH (NOLOCK)
    INNER JOIN ${draft} AS d WITH (NOLOCK)
      ON d.Id = mr.PayRowId AND d.TransactionId = mr.TransactionId
    WHERE mr.Family = N'yarane'
      AND mr.TransactionId = ${alias}.TransactionId
      AND mr.PayRowId IS NOT NULL
      AND mr.Matched = 1
      AND mr.SourceTable LIKE N'%[_]Draft'
      ${decisionFilter}
  )`;
    }
    return `AND ${alias}.Id IN (
    SELECT mr.PayRowId
    FROM ${RETURN_TABLE} AS mr WITH (NOLOCK)
    WHERE mr.Family = N'${family}'
      AND mr.TransactionId = ${alias}.TransactionId
      AND mr.PayRowId IS NOT NULL
      AND mr.Matched = 1
      AND mr.SourceTable LIKE N'%[_]Draft'
      ${decisionFilter}
  )`;
  }

  const live = family === "mostamari" ? MOSTAMARI_LIVE : YARANE_LIVE;
  if (payTable !== live) return "AND 1 = 0";

  if (family === "yarane") {
    return `AND (
    ${alias}.CenterId IN (
      SELECT d.CenterId
      FROM ${RETURN_TABLE} AS mr WITH (NOLOCK)
      INNER JOIN ${draft} AS d WITH (NOLOCK)
        ON d.Id = mr.PayRowId AND d.TransactionId = mr.TransactionId
      WHERE mr.Family = N'yarane'
        AND mr.TransactionId = ${alias}.TransactionId
        AND mr.Matched = 1
        AND mr.PayRowId IS NOT NULL
        ${decisionFilter}
    )
    OR ${alias}.CenterId IN (
      SELECT source.CenterId
      FROM ${RETURN_TABLE} AS mr WITH (NOLOCK)
      INNER JOIN ${live} AS source WITH (NOLOCK)
        ON source.Id = mr.PayRowId AND source.TransactionId = mr.TransactionId
      WHERE mr.Family = N'yarane'
        AND mr.TransactionId = ${alias}.TransactionId
        AND mr.Matched = 1
        AND mr.SourceTable = N'${live}'
        ${decisionFilter}
    )
  )`;
  }

  return `AND (
    EXISTS (
      SELECT 1
      FROM ${RETURN_TABLE} AS mr WITH (NOLOCK)
      INNER JOIN ${draft} AS d WITH (NOLOCK)
        ON d.Id = mr.PayRowId AND d.TransactionId = mr.TransactionId
      WHERE mr.Family = N'mostamari'
        AND mr.TransactionId = ${alias}.TransactionId
        AND mr.Matched = 1
        AND mr.PayRowId IS NOT NULL
        AND d.PersonId = ${alias}.PersonId
        AND d.SupplyLocationId = ${alias}.SupplyLocationId
        AND LTRIM(RTRIM(ISNULL(${alias}.AccountNumber, N''))) = LTRIM(RTRIM(ISNULL(d.AccountNumber, N'')))
        AND ISNULL(${alias}.Money, 0) = ISNULL(d.Money, 0)
        ${decisionFilter}
    )
    OR ${alias}.Id IN (
      SELECT mr.PayRowId
      FROM ${RETURN_TABLE} AS mr WITH (NOLOCK)
      WHERE mr.Family = N'mostamari'
        AND mr.TransactionId = ${alias}.TransactionId
        AND mr.Matched = 1
        AND mr.PayRowId IS NOT NULL
        AND mr.SourceTable = N'${live}'
        ${decisionFilter}
    )
  )`;
}

type ParsedErrorRow = {
  disketteRow: number | null;
  partHint?: number;
  nid: string;
  sheba: string;
  account: string;
  money: number | null;
  name: string;
  errorText: string;
};

function mohebErrorText(
  family: MohebFamily,
  fileError: string,
  match: Candidate | null,
  rejectedSheba: string,
) {
  const file = String(fileError || "").trim();
  const parts = [file || "ستون خطا در فایل محب خالی است"];
  if (!match) {
    parts.push("این ردیف به لیست پرداخت وصل نشد");
    return parts.join("؛ ");
  }
  if (family === "yarane") {
    parts.push(
      match.sheba && rejectedSheba && match.sheba !== rejectedSheba
        ? `شبای ردشده با شبای دانلود فعلی فرق دارد؛ دانلود ${match.sheba}`
        : "شبای ردشده همان شبای دانلود است",
    );
  }
  return parts.join("؛ ");
}

function partitionOf(disketteRow: number, partSize: number) {
  if (!Number.isFinite(disketteRow) || disketteRow <= 0) {
    return { partNo: null as number | null, partRow: null as number | null };
  }
  if (!Number.isFinite(partSize) || partSize <= 0) {
    return { partNo: 1, partRow: disketteRow };
  }
  return {
    partNo: Math.floor((disketteRow - 1) / partSize) + 1,
    partRow: ((disketteRow - 1) % partSize) + 1,
  };
}

function parseErrorWorkbook(buf: Buffer): ParsedErrorRow[] {
  const wb = XLSX.read(buf, { type: "buffer", raw: false });
  const sheet = wb.Sheets[wb.SheetNames[0] || ""];
  if (!sheet) throw new Error("برگه‌ای در فایل محب نیست");
  const matrix = XLSX.utils.sheet_to_json<(string | number | null)[]>(sheet, {
    header: 1,
    defval: "",
    raw: false,
  });
  if (!matrix.length) throw new Error("فایل خطای محب خالی است");

  let headerIdx = 0;
  for (let i = 0; i < Math.min(matrix.length, 8); i++) {
    const headers = (matrix[i] || []).map((c) => String(c ?? ""));
    if (
      pickCol(headers, [
        "شماره سطر",
        "کد ملی",
        "شناسه",
        "شبا",
        "nid",
        "sheba",
        "حساب",
      ]) >= 0
    ) {
      headerIdx = i;
      break;
    }
  }
  const headers = (matrix[headerIdx] || []).map((c) => String(c ?? ""));
  const rowIdx = pickCol(headers, ["شماره سطر", "سطر", "row"]);
  const nidIdx = pickCol(headers, [
    "شناسه/کد ملی گیرنده/ذینفع",
    "شناسه/کد ملی گیرنده/ذی‌نفع",
    "کد ملی",
    "کدملی",
    "شناسه ملی",
    "nid",
    "nationalid",
    "receivernid",
  ]);
  const shebaIdx = pickCol(headers, ["شماره شبا مقصد", "شبا", "sheba", "iban"]);
  const accIdx = pickCol(headers, ["شماره حساب", "حساب", "account"]);
  const moneyIdx = pickCol(headers, ["مبلغ (ریال)", "مبلغ درخواستی", "مبلغ", "money"]);
  const nameIdx = pickCol(headers, ["نام و نام خانوادگی", "نام", "name", "مرکز"]);
  const errIdx = pickCol(headers, [
    "علت/کد علت برگشت در سامانه پرداخت",
    "علت برگشت",
    "خطا",
    "شرح خطا",
    "دلیل",
    "توضیح",
    "error",
    "message",
  ]);

  if (rowIdx < 0 && nidIdx < 0 && shebaIdx < 0 && accIdx < 0) {
    throw new Error(
      "ستون شماره سطر، کد ملی یا شبا در فایل خطای محب پیدا نشد",
    );
  }

  const rows: ParsedErrorRow[] = [];
  for (let i = headerIdx + 1; i < matrix.length; i++) {
    const line = matrix[i] || [];
    const rowRaw = rowIdx >= 0 ? digits(line[rowIdx]) : "";
    const disketteRow = rowRaw ? Number(rowRaw) : null;
    const nidCell = nidIdx >= 0 ? String(line[nidIdx] ?? "").trim() : "";
    const shebaCell = shebaIdx >= 0 ? String(line[shebaIdx] ?? "").trim() : "";
    // Official Moheb template: sheba may be a bare IBAN or a sentence that contains it.
    const sheba = shebaFromErrorRow(line, shebaIdx);
    const nid = nidFromErrorRow(line, nidIdx, shebaIdx);
    const account = accIdx >= 0 ? digits(line[accIdx]) : "";
    const money = moneyIdx >= 0 ? moneyKey(line[moneyIdx]) : null;
    const name = nameIdx >= 0 ? String(line[nameIdx] ?? "").trim() : "";
    const errorFromCol = errIdx >= 0 ? String(line[errIdx] ?? "").trim() : "";
    const extraErrors = line
      .map((cell, idx) => ({ cell: String(cell ?? "").trim(), idx }))
      .filter(
        (item) =>
          item.cell &&
          item.idx !== rowIdx &&
          item.idx !== shebaIdx &&
          item.idx !== nidIdx &&
          /[\u0600-\u06FF]/.test(item.cell),
      )
      .map((item) => item.cell);
    const errorParts = [
      errorFromCol,
      /[\u0600-\u06FF]/.test(shebaCell) ? shebaCell : "",
      nid ? "" : nidCell,
      ...extraErrors,
    ].filter((text) => text && /[\u0600-\u06FFA-Za-z]/.test(text));
    const errorText = [...new Set(errorParts)].join("؛ ");
    if (!disketteRow && !nid && !sheba && !account) continue;
    rows.push({
      disketteRow: disketteRow && disketteRow > 0 ? disketteRow : null,
      nid,
      sheba,
      account,
      money,
      name,
      errorText,
    });
  }
  if (!rows.length) throw new Error("ردیفی در فایل خطای محب پیدا نشد");
  return rows;
}

type Candidate = {
  payRowId: number;
  disketteRow: number | null;
  personId: number;
  supplyOrCenterId: string;
  firstName: string;
  lastName: string;
  nid: string;
  receiverNid: string;
  sheba: string;
  account: string;
  money: number;
  supplyOrCenter: string;
  /** Yarane: download sheba plus raw Account/IBN, so a Moheb reject of either can join. */
  shebas?: string[];
};

type DisketteJoinOpts = {
  partSize: number;
  /** 0 = شماره سطر is already the global diskette row. */
  partNo: number;
  ibnScope: MostamariExportIbnScope;
  nationScope: MostamariExportNationScope;
};

function globalRowFromFile(
  fileRow: number,
  partSize: number,
  partNo: number,
): number {
  if (partSize > 0 && partNo >= 1) return (partNo - 1) * partSize + fileRow;
  return fileRow;
}

async function mostamariHoldPred(payTable: string): Promise<string> {
  const present = await mostamariNotPaidColumnsPresent().catch(() => false);
  if (!present) return "";
  if (!(await columnExists(payTable, "IsNotPaid"))) return "";
  return `AND ${sqlIsPayable("l")}`;
}

async function resolveMostamariIbnSource(): Promise<"calc" | "ibn"> {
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

function mostamariIbnPred(
  scope: MostamariExportIbnScope,
  ibn: "calc" | "ibn",
): string {
  const col = ibn === "calc" ? "i.ShebaNumber" : "i.IBN";
  if (scope === "with-ibn") {
    return `AND ${col} IS NOT NULL AND LTRIM(RTRIM(${col})) <> N'' AND LOWER(LTRIM(RTRIM(${col}))) <> N'null'`;
  }
  if (scope === "without-ibn") {
    return `AND (${col} IS NULL OR LTRIM(RTRIM(${col})) = N'' OR LOWER(LTRIM(RTRIM(${col}))) = N'null')`;
  }
  return "";
}

function nationPred(scope: MostamariExportNationScope, alias: string): string {
  if (scope === "iranian") return `AND ISNULL(${alias}.IsIranian, 0) = 1`;
  if (scope === "non-iranian") return `AND ISNULL(${alias}.IsIranian, 0) = 0`;
  return "";
}

/**
 * Ordered Moheb diskette rows. Row numbers follow the download order
 * (mostamari ORDER BY Id, yarane ORDER BY Id DESC) and are NOT shifted
 * when earlier Moheb returns are saved, so a re-upload still hits the
 * same diskette line that was sent to Moheb.
 */
async function loadMostamariDisketteRows(
  trId: number,
  payTable: string,
  rowNumbers: number[],
  opts: DisketteJoinOpts,
): Promise<Candidate[]> {
  const wanted = [...new Set(rowNumbers.filter((n) => n > 0))];
  if (!wanted.length) return [];
  const pool = await getReadPool();
  const ibn = await resolveMostamariIbnSource();
  const hold = await mostamariHoldPred(payTable);
  const fromIbn =
    ibn === "calc" ? "dbo.IBN_AccountNumber_Calculate" : "dbo.IBN_AccountNumber";
  const ibnPick =
    ibn === "calc"
      ? "ix.ShebaNumber AS ShebaNumber"
      : "ix.IBN AS ShebaNumber";
  const shebaExpr =
    ibn === "calc" ? "LTRIM(RTRIM(i.ShebaNumber))" : "LTRIM(RTRIM(i.IBN))";
  const out: Candidate[] = [];
  for (let i = 0; i < wanted.length; i += 400) {
    const chunk = wanted.slice(i, i + 400);
    const req = pool.request();
    req.timeout = 180_000;
    req.input("id", sql.Int, trId);
    const rs = await req.query(`
      ;WITH ordered AS (
        SELECT
          ROW_NUMBER() OVER (ORDER BY l.Id) AS DisketteRow,
          l.Id AS PayRowId,
          l.PersonId AS PersonId,
          CONVERT(nvarchar(20), l.SupplyLocationId) AS SupplyOrCenterId,
          LTRIM(RTRIM(ISNULL(Person.FirstName, N''))) AS FirstName,
          LTRIM(RTRIM(ISNULL(Person.LastName, N''))) AS LastName,
          LTRIM(RTRIM(ISNULL(Person.NID, N''))) AS NID,
          LTRIM(RTRIM(ISNULL(
            COALESCE(NULLIF(LTRIM(RTRIM(cp.ReceiverNID)), N''), CAST(Person.NID AS nvarchar(30))),
            N''
          ))) AS ReceiverNID,
          ${shebaExpr} AS Sheba,
          LTRIM(RTRIM(ISNULL(l.AccountNumber, N''))) AS AccountNumber,
          CONVERT(bigint, ISNULL(l.Money, 0)) AS Money,
          CONVERT(nvarchar(20), l.SupplyLocationId) AS SupplyOrCenter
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
          ${hold}
          ${mostamariIbnPred(opts.ibnScope, ibn)}
          ${nationPred(opts.nationScope, "Person")}
      )
      SELECT *
      FROM ordered
      WHERE DisketteRow IN (${chunk.map((n) => Math.floor(n)).join(",")})
    `);
    for (const r of rs.recordset as Array<Record<string, unknown>>) {
      out.push({
        payRowId: Number(r.PayRowId) || 0,
        disketteRow: Number(r.DisketteRow) || null,
        personId: Number(r.PersonId) || 0,
        supplyOrCenterId: String(r.SupplyOrCenterId || ""),
        firstName: String(r.FirstName || ""),
        lastName: String(r.LastName || ""),
        nid: String(r.NID || ""),
        receiverNid: String(r.ReceiverNID || ""),
        sheba: shebaKey(r.Sheba),
        account: digits(r.AccountNumber),
        money: Number(r.Money) || 0,
        supplyOrCenter: String(r.SupplyOrCenter || ""),
      });
    }
  }
  return out;
}

async function loadYaraneDisketteRows(
  trId: number,
  payTable: string,
  rowNumbers: number[],
  opts: DisketteJoinOpts,
): Promise<Candidate[]> {
  const wanted = [...new Set(rowNumbers.filter((n) => n > 0))];
  if (!wanted.length) return [];
  const pool = await getReadPool();
  const ibnPred =
    opts.ibnScope === "with-ibn"
      ? `AND ${YARANE_SHEBA_SQL} LIKE N'IR%'`
      : opts.ibnScope === "without-ibn"
        ? `AND NOT (${YARANE_SHEBA_SQL} LIKE N'IR%')`
        : "";
  const out: Candidate[] = [];
  for (let i = 0; i < wanted.length; i += 400) {
    const chunk = wanted.slice(i, i + 400);
    const req = pool.request();
    req.timeout = 180_000;
    req.input("id", sql.Int, trId);
    const rs = await req.query(`
      ;WITH ordered AS (
        SELECT
          ROW_NUMBER() OVER (ORDER BY p.Id DESC) AS DisketteRow,
          p.Id AS PayRowId,
          p.PersonId AS PersonId,
          CONVERT(nvarchar(20), p.CenterId) AS SupplyOrCenterId,
          LTRIM(RTRIM(ISNULL(per.FirstName, N''))) AS FirstName,
          LTRIM(RTRIM(ISNULL(per.LastName, N''))) AS LastName,
          LTRIM(RTRIM(ISNULL(per.NID, N''))) AS NID,
          LTRIM(RTRIM(ISNULL(cntr.NationalId, N''))) AS ReceiverNID,
          ${YARANE_SHEBA_SQL} AS Sheba,
          LTRIM(RTRIM(ISNULL(p.CenterAccount, N''))) AS AccountNumber,
          CONVERT(bigint, ISNULL(p.UniverseSubsidy, 0)) AS Money,
          LTRIM(RTRIM(ISNULL(cntr.CenterTitle, N''))) AS SupplyOrCenter
        FROM ${payTable} AS p WITH (NOLOCK)
        INNER JOIN dbo.Center AS cntr WITH (NOLOCK) ON p.CenterId = cntr.CenterId
        INNER JOIN dbo.Person AS per WITH (NOLOCK) ON per.ID = p.PersonId
        INNER JOIN dbo.CenterSubCatagory AS ssc WITH (NOLOCK)
          ON ssc.CenterSubCatagoryId = cntr.CenterSubCatagoryId
        WHERE p.TransactionId = @id
          ${ibnPred}
          ${nationPred(opts.nationScope, "per")}
      )
      SELECT *
      FROM ordered
      WHERE DisketteRow IN (${chunk.map((n) => Math.floor(n)).join(",")})
    `);
    for (const r of rs.recordset as Array<Record<string, unknown>>) {
      out.push({
        payRowId: Number(r.PayRowId) || 0,
        disketteRow: Number(r.DisketteRow) || null,
        personId: Number(r.PersonId) || 0,
        supplyOrCenterId: String(r.SupplyOrCenterId || ""),
        firstName: String(r.FirstName || ""),
        lastName: String(r.LastName || ""),
        nid: String(r.NID || ""),
        receiverNid: String(r.ReceiverNID || ""),
        sheba: shebaKey(r.Sheba),
        account: digits(r.AccountNumber),
        money: Number(r.Money) || 0,
        supplyOrCenter: String(r.SupplyOrCenter || ""),
      });
    }
  }
  return out;
}

function mapDisketteCandidate(r: Record<string, unknown>): Candidate {
  return {
    payRowId: Number(r.PayRowId) || 0,
    disketteRow: Number(r.DisketteRow) || null,
    personId: Number(r.PersonId) || 0,
    supplyOrCenterId: String(r.SupplyOrCenterId || ""),
    firstName: String(r.FirstName || ""),
    lastName: String(r.LastName || ""),
    nid: String(r.NID || ""),
    receiverNid: String(r.ReceiverNID || ""),
    sheba: shebaKey(r.Sheba),
    account: digits(r.AccountNumber),
    money: Number(r.Money) || 0,
    supplyOrCenter: String(r.SupplyOrCenter || ""),
  };
}

/** One ordered scan of the draft diskette. Used for large Moheb error files. */
async function loadMostamariDisketteAll(
  trId: number,
  payTable: string,
  opts: DisketteJoinOpts,
): Promise<Candidate[]> {
  const pool = await getReadPool();
  const ibn = await resolveMostamariIbnSource();
  const hold = await mostamariHoldPred(payTable);
  const fromIbn =
    ibn === "calc" ? "dbo.IBN_AccountNumber_Calculate" : "dbo.IBN_AccountNumber";
  const ibnPick =
    ibn === "calc" ? "ix.ShebaNumber AS ShebaNumber" : "ix.IBN AS ShebaNumber";
  const shebaExpr =
    ibn === "calc" ? "LTRIM(RTRIM(i.ShebaNumber))" : "LTRIM(RTRIM(i.IBN))";
  const req = pool.request();
  req.timeout = 180_000;
  req.input("id", sql.Int, trId);
  const rs = await req.query(`
    SELECT
      ROW_NUMBER() OVER (ORDER BY l.Id) AS DisketteRow,
      l.Id AS PayRowId,
      l.PersonId AS PersonId,
      CONVERT(nvarchar(20), l.SupplyLocationId) AS SupplyOrCenterId,
      LTRIM(RTRIM(ISNULL(Person.FirstName, N''))) AS FirstName,
      LTRIM(RTRIM(ISNULL(Person.LastName, N''))) AS LastName,
      LTRIM(RTRIM(ISNULL(Person.NID, N''))) AS NID,
      LTRIM(RTRIM(ISNULL(
        COALESCE(NULLIF(LTRIM(RTRIM(cp.ReceiverNID)), N''), CAST(Person.NID AS nvarchar(30))),
        N''
      ))) AS ReceiverNID,
      ${shebaExpr} AS Sheba,
      LTRIM(RTRIM(ISNULL(l.AccountNumber, N''))) AS AccountNumber,
      CONVERT(bigint, ISNULL(l.Money, 0)) AS Money,
      CONVERT(nvarchar(20), l.SupplyLocationId) AS SupplyOrCenter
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
      ${hold}
      ${mostamariIbnPred(opts.ibnScope, ibn)}
      ${nationPred(opts.nationScope, "Person")}
    ORDER BY l.Id
  `);
  return (rs.recordset as Array<Record<string, unknown>>).map(mapDisketteCandidate);
}

async function loadYaraneDisketteAll(
  trId: number,
  payTable: string,
  opts: DisketteJoinOpts,
): Promise<Candidate[]> {
  const pool = await getReadPool();
  const ibnPred =
    opts.ibnScope === "with-ibn"
      ? `AND ${YARANE_SHEBA_SQL} LIKE N'IR%'`
      : opts.ibnScope === "without-ibn"
        ? `AND NOT (${YARANE_SHEBA_SQL} LIKE N'IR%')`
        : "";
  const req = pool.request();
  req.timeout = 180_000;
  req.input("id", sql.Int, trId);
  const rs = await req.query(`
    SELECT
      ROW_NUMBER() OVER (ORDER BY p.Id DESC) AS DisketteRow,
      p.Id AS PayRowId,
      p.PersonId AS PersonId,
      CONVERT(nvarchar(20), p.CenterId) AS SupplyOrCenterId,
      LTRIM(RTRIM(ISNULL(per.FirstName, N''))) AS FirstName,
      LTRIM(RTRIM(ISNULL(per.LastName, N''))) AS LastName,
      LTRIM(RTRIM(ISNULL(per.NID, N''))) AS NID,
          LTRIM(RTRIM(ISNULL(cntr.NationalId, N''))) AS ReceiverNID,
          ${YARANE_SHEBA_SQL} AS Sheba,
          LTRIM(RTRIM(ISNULL(cntr.Account, N''))) AS CenterAccountRaw,
          LTRIM(RTRIM(ISNULL(cntr.IBN, N''))) AS CenterIbnRaw,
          LTRIM(RTRIM(ISNULL(p.CenterAccount, N''))) AS AccountNumber,
          CONVERT(bigint, ISNULL(p.UniverseSubsidy, 0)) AS Money,
          LTRIM(RTRIM(ISNULL(cntr.CenterTitle, N''))) AS SupplyOrCenter
        FROM ${payTable} AS p WITH (NOLOCK)
        INNER JOIN dbo.Center AS cntr WITH (NOLOCK) ON p.CenterId = cntr.CenterId
        INNER JOIN dbo.Person AS per WITH (NOLOCK) ON per.ID = p.PersonId
        INNER JOIN dbo.CenterSubCatagory AS ssc WITH (NOLOCK)
          ON ssc.CenterSubCatagoryId = cntr.CenterSubCatagoryId
        WHERE p.TransactionId = @id
          ${ibnPred}
          ${nationPred(opts.nationScope, "per")}
    ORDER BY p.Id DESC
  `);
  const fixes = await loadShebaDownloadFixes(trId, "yarane");
  return (rs.recordset as Array<Record<string, unknown>>).map((r) => {
    const row = mapDisketteCandidate(r);
    const saved = fixes.get(row.supplyOrCenterId);
    const savedSheba = saved?.sheba && /^IR\d{24}$/.test(saved.sheba) ? saved.sheba : "";
    const download = savedSheba || extractSheba(row.sheba) || shebaKey(row.sheba);
    const shebas = [
      download,
      extractSheba(r.CenterAccountRaw),
      extractSheba(r.CenterIbnRaw),
      extractSheba(r.AccountNumber),
      extractSheba(row.sheba),
    ].filter((item, index, all) => item && all.indexOf(item) === index);
    return {
      ...row,
      sheba: download || row.sheba,
      nid: saved?.nid || row.nid,
      receiverNid: saved?.nid || row.receiverNid,
      shebas,
    };
  });
}

function dedupeErrorRows(
  errors: ParsedErrorRow[],
  family: MohebFamily = "mostamari",
): {
  rows: ParsedErrorRow[];
  removed: number;
} {
  const map = new Map<string, ParsedErrorRow>();
  for (const err of errors) {
    // یارانه: چند مرکز می‌توانند یک شبای ردشده داشته باشند و مبلغشان فرق کند.
    // حذف فقط وقتی همان سطر، همان شبا، همان شناسه و همان مبلغ دوباره آمده باشد.
    const key =
      family === "yarane" && err.sheba
        ? `yarane:${err.partHint || 0}|${err.sheba}|${err.nid}|${err.money ?? ""}|${err.disketteRow ?? ""}`
        : err.sheba
          ? `sheba:${err.partHint || 0}|${err.sheba}`
          : err.disketteRow
            ? `row:${err.partHint || 0}|${err.disketteRow}`
            : `nid:${err.nid}|${err.account}|${err.money ?? ""}`;
    const prev = map.get(key);
    if (!prev) {
      map.set(key, { ...err });
      continue;
    }
    if (err.errorText && !prev.errorText.includes(err.errorText)) {
      prev.errorText = prev.errorText
        ? `${prev.errorText}؛ ${err.errorText}`
        : err.errorText;
    }
    if (!prev.disketteRow && err.disketteRow) prev.disketteRow = err.disketteRow;
    if (!prev.nid && err.nid) prev.nid = err.nid;
    if (prev.money == null && err.money != null) prev.money = err.money;
  }
  return { rows: [...map.values()], removed: errors.length - map.size };
}

async function loadMostamariDisketteBySheba(
  trId: number,
  payTable: string,
  shebas: string[],
  opts: DisketteJoinOpts,
): Promise<Candidate[]> {
  const wanted = [...new Set(shebas.filter(Boolean))];
  if (!wanted.length) return [];
  const pool = await getReadPool();
  const ibn = await resolveMostamariIbnSource();
  const hold = await mostamariHoldPred(payTable);
  const fromIbn =
    ibn === "calc" ? "dbo.IBN_AccountNumber_Calculate" : "dbo.IBN_AccountNumber";
  const ibnPick =
    ibn === "calc" ? "ix.ShebaNumber AS ShebaNumber" : "ix.IBN AS ShebaNumber";
  const shebaExpr =
    ibn === "calc" ? "LTRIM(RTRIM(i.ShebaNumber))" : "LTRIM(RTRIM(i.IBN))";
  const req = pool.request();
  req.timeout = 180_000;
  req.input("id", sql.Int, trId);
  const rs = await req.query(`
    ;WITH ordered AS (
      SELECT
        ROW_NUMBER() OVER (ORDER BY l.Id) AS DisketteRow,
        l.Id AS PayRowId,
        l.PersonId AS PersonId,
        CONVERT(nvarchar(20), l.SupplyLocationId) AS SupplyOrCenterId,
        LTRIM(RTRIM(ISNULL(Person.FirstName, N''))) AS FirstName,
        LTRIM(RTRIM(ISNULL(Person.LastName, N''))) AS LastName,
        LTRIM(RTRIM(ISNULL(Person.NID, N''))) AS NID,
        LTRIM(RTRIM(ISNULL(
          COALESCE(NULLIF(LTRIM(RTRIM(cp.ReceiverNID)), N''), CAST(Person.NID AS nvarchar(30))),
          N''
        ))) AS ReceiverNID,
        ${shebaExpr} AS Sheba,
        LTRIM(RTRIM(ISNULL(l.AccountNumber, N''))) AS AccountNumber,
        CONVERT(bigint, ISNULL(l.Money, 0)) AS Money,
        CONVERT(nvarchar(20), l.SupplyLocationId) AS SupplyOrCenter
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
        ${hold}
        ${mostamariIbnPred(opts.ibnScope, ibn)}
        ${nationPred(opts.nationScope, "Person")}
    )
    SELECT *
    FROM ordered
    WHERE UPPER(REPLACE(ISNULL(Sheba, N''), N' ', N'')) IN (${wanted
      .map((s) => `N'${s.replace(/'/g, "")}'`)
      .join(",")})
  `);
  return (rs.recordset as Array<Record<string, unknown>>).map((r) => ({
    payRowId: Number(r.PayRowId) || 0,
    disketteRow: Number(r.DisketteRow) || null,
    personId: Number(r.PersonId) || 0,
    supplyOrCenterId: String(r.SupplyOrCenterId || ""),
    firstName: String(r.FirstName || ""),
    lastName: String(r.LastName || ""),
    nid: String(r.NID || ""),
    receiverNid: String(r.ReceiverNID || ""),
    sheba: shebaKey(r.Sheba),
    account: digits(r.AccountNumber),
    money: Number(r.Money) || 0,
    supplyOrCenter: String(r.SupplyOrCenter || ""),
  }));
}

function candidateSheba(row: Candidate): string {
  return extractSheba(row.sheba) || extractSheba(row.account);
}

function rowJoinAccepts(err: ParsedErrorRow, row: Candidate | undefined): boolean {
  if (!row) return false;
  const rowSheba = candidateSheba(row);
  if (err.sheba && (!rowSheba || err.sheba !== rowSheba)) return false;
  if (err.money != null && row.money && err.money !== row.money) return false;
  return true;
}

function detectHeaderOffset(
  errors: ParsedErrorRow[],
  byRow: Map<number, Candidate>,
  partSize: number,
  partNo: number,
): number {
  let hits0 = 0;
  let hitsHeader = 0;
  for (const err of errors) {
    if (!err.disketteRow || !err.sheba) continue;
    const direct = byRow.get(globalRowFromFile(err.disketteRow, partSize, partNo));
    const header =
      err.disketteRow > 1
        ? byRow.get(globalRowFromFile(err.disketteRow - 1, partSize, partNo))
        : undefined;
    if (direct?.sheba && direct.sheba === err.sheba) hits0 += 1;
    if (header?.sheba && header.sheba === err.sheba) hitsHeader += 1;
  }
  return hitsHeader > hits0 ? -1 : 0;
}

async function loadMostamariCandidates(
  trId: number,
  keys: ParsedErrorRow[],
  payTable: string,
): Promise<Candidate[]> {
  const nids = [...new Set(keys.map((k) => k.nid).filter(Boolean))];
  const shebas = [...new Set(keys.map((k) => k.sheba).filter(Boolean))];
  const accounts = [...new Set(keys.map((k) => k.account).filter(Boolean))];
  if (!nids.length && !shebas.length && !accounts.length) return [];

  const pool = await getReadPool();
  const shebaExpr = await mostamariShebaExpr();
  const req = pool.request();
  req.timeout = 180_000;
  req.input("id", sql.Int, trId);
  const nidPred = nids.length
    ? `OR RIGHT(REPLICATE('0', 10) + REPLACE(LTRIM(RTRIM(ISNULL(Person.NID, N''))), N' ', N''), 10) IN (${nids
        .map((n) => `N'${n.replace(/'/g, "")}'`)
        .join(",")})
       OR RIGHT(REPLICATE('0', 10) + REPLACE(LTRIM(RTRIM(ISNULL(cp.ReceiverNID, N''))), N' ', N''), 10) IN (${nids
         .map((n) => `N'${n.replace(/'/g, "")}'`)
         .join(",")})`
    : "";
  const shebaPred = shebas.length
    ? `OR UPPER(REPLACE(${shebaExpr}, N' ', N'')) IN (${shebas
        .map((s) => `N'${s.replace(/'/g, "")}'`)
        .join(",")})`
    : "";
  const accPred = accounts.length
    ? `OR REPLACE(LTRIM(RTRIM(ISNULL(p.AccountNumber, N''))), N' ', N'') IN (${accounts
        .map((a) => `N'${a.replace(/'/g, "")}'`)
        .join(",")})`
    : "";

  const rs = await req.query(`
    SELECT
      p.Id AS PayRowId,
      LTRIM(RTRIM(ISNULL(Person.FirstName, N''))) AS FirstName,
      LTRIM(RTRIM(ISNULL(Person.LastName, N''))) AS LastName,
      LTRIM(RTRIM(ISNULL(Person.NID, N''))) AS NID,
      LTRIM(RTRIM(ISNULL(cp.ReceiverNID, N''))) AS ReceiverNID,
      ${shebaExpr} AS Sheba,
      LTRIM(RTRIM(ISNULL(p.AccountNumber, N''))) AS AccountNumber,
      CONVERT(bigint, ISNULL(p.Money, 0)) AS Money,
      CONVERT(nvarchar(20), p.SupplyLocationId) AS SupplyOrCenter
    FROM ${payTable} AS p WITH (NOLOCK)
    INNER JOIN dbo.Person WITH (NOLOCK) ON Person.ID = p.PersonId
    OUTER APPLY (
      SELECT TOP (1) cpx.ReceiverNID
      FROM dbo.ContinusPayment AS cpx WITH (NOLOCK)
      WHERE cpx.PersonId = p.PersonId
        AND cpx.ContinusPaymentSupplyLocationId = p.SupplyLocationId
    ) AS cp
    LEFT JOIN dbo.IBN_AccountNumber_Calculate AS i WITH (NOLOCK)
      ON LTRIM(RTRIM(i.AccountNumber)) COLLATE DATABASE_DEFAULT
       = LTRIM(RTRIM(p.AccountNumber)) COLLATE DATABASE_DEFAULT
    WHERE p.TransactionId = @id
      AND (1 = 0 ${nidPred} ${shebaPred} ${accPred})
  `);

  return (rs.recordset as Array<Record<string, unknown>>).map((r) => ({
    payRowId: Number(r.PayRowId) || 0,
    disketteRow: null,
    personId: 0,
    supplyOrCenterId: String(r.SupplyOrCenter || ""),
    firstName: String(r.FirstName || ""),
    lastName: String(r.LastName || ""),
    nid: String(r.NID || ""),
    receiverNid: String(r.ReceiverNID || ""),
    sheba: shebaKey(r.Sheba),
    account: digits(r.AccountNumber),
    money: Number(r.Money) || 0,
    supplyOrCenter: String(r.SupplyOrCenter || ""),
  }));
}

async function loadYaraneCandidates(
  trId: number,
  keys: ParsedErrorRow[],
  payTable: string,
): Promise<Candidate[]> {
  const nids = [...new Set(keys.map((k) => k.nid).filter(Boolean))];
  const accounts = [...new Set(keys.map((k) => k.account).filter(Boolean))];
  if (!nids.length && !accounts.length) return [];
  const pool = await getReadPool();
  const req = pool.request();
  req.timeout = 120_000;
  req.input("id", sql.Int, trId);
  const nidPred = nids.length
    ? `OR RIGHT(REPLICATE('0', 10) + REPLACE(LTRIM(RTRIM(ISNULL(per.NID, N''))), N' ', N''), 10) IN (${nids
        .map((n) => `N'${n.replace(/'/g, "")}'`)
        .join(",")})
       OR RIGHT(REPLICATE('0', 10) + REPLACE(LTRIM(RTRIM(ISNULL(cntr.NationalId, N''))), N' ', N''), 10) IN (${nids
         .map((n) => `N'${n.replace(/'/g, "")}'`)
         .join(",")})`
    : "";
  const accPred = accounts.length
    ? `OR REPLACE(LTRIM(RTRIM(ISNULL(p.CenterAccount, N''))), N' ', N'') IN (${accounts
        .map((a) => `N'${a.replace(/'/g, "")}'`)
        .join(",")})`
    : "";
  const rs = await req.query(`
    SELECT
      p.Id AS PayRowId,
      LTRIM(RTRIM(ISNULL(per.FirstName, N''))) AS FirstName,
      LTRIM(RTRIM(ISNULL(per.LastName, N''))) AS LastName,
      LTRIM(RTRIM(ISNULL(per.NID, N''))) AS NID,
      LTRIM(RTRIM(ISNULL(cntr.NationalId, N''))) AS ReceiverNID,
      ${YARANE_SHEBA_SQL} AS Sheba,
      LTRIM(RTRIM(ISNULL(p.CenterAccount, N''))) AS AccountNumber,
      CONVERT(bigint, ISNULL(p.UniverseSubsidy, 0)) AS Money,
      LTRIM(RTRIM(ISNULL(cntr.CenterTitle, N''))) AS SupplyOrCenter
    FROM ${payTable} AS p WITH (NOLOCK)
    INNER JOIN dbo.Person AS per WITH (NOLOCK) ON per.ID = p.PersonId
    INNER JOIN dbo.Center AS cntr WITH (NOLOCK) ON cntr.CenterId = p.CenterId
    WHERE p.TransactionId = @id
      AND (1 = 0 ${nidPred} ${accPred})
  `);
  return (rs.recordset as Array<Record<string, unknown>>).map((r) => ({
    payRowId: Number(r.PayRowId) || 0,
    disketteRow: null,
    personId: 0,
    supplyOrCenterId: String(r.SupplyOrCenter || ""),
    firstName: String(r.FirstName || ""),
    lastName: String(r.LastName || ""),
    nid: String(r.NID || ""),
    receiverNid: String(r.ReceiverNID || ""),
    sheba: "",
    account: digits(r.AccountNumber),
    money: Number(r.Money) || 0,
    supplyOrCenter: String(r.SupplyOrCenter || ""),
  }));
}

function scoreMatch(err: ParsedErrorRow, row: Candidate): number {
  let score = 0;
  const rowNids = new Set([nidKey(row.nid), nidKey(row.receiverNid)].filter(Boolean));
  if (err.nid && rowNids.has(err.nid)) score += 4;
  if (err.sheba && row.sheba && err.sheba === row.sheba) score += 5;
  if (err.account && row.account && err.account === row.account) score += 3;
  if (err.money != null && err.money === row.money) score += 1;
  return score;
}

function matchErrors(errors: ParsedErrorRow[], candidates: Candidate[]) {
  const used = new Set<number>();
  return errors.map((err) => {
    let best: Candidate | null = null;
    let bestScore = 0;
    for (const row of candidates) {
      if (used.has(row.payRowId)) continue;
      const score = scoreMatch(err, row);
      if (score > bestScore) {
        bestScore = score;
        best = row;
      }
    }
    // Need at least a national-id, sheba, or account hit.
    if (!best || bestScore < 3) return { err, match: null as Candidate | null };
    used.add(best.payRowId);
    return { err, match: best };
  });
}

let returnSchemaReadyFor = "";

async function ensureReturnTable(): Promise<void> {
  if (!targetAllowsWrites()) {
    throw new Error("نوشتن جدول برگشتی محب روی این پایگاه مجاز نیست");
  }
  const target = getDbTarget();
  if (returnSchemaReadyFor === target) return;
  const pool = await getWritePool();
  const req = pool.request();
  req.timeout = 60_000;
  await req.query(`
    IF OBJECT_ID(N'${RETURN_TABLE}', N'U') IS NULL
    BEGIN
      CREATE TABLE ${RETURN_TABLE} (
        Id bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_PayedMohebReturn PRIMARY KEY,
        Family nvarchar(20) NOT NULL,
        TransactionId int NULL,
        RemovedFromTransactionId int NULL,
        PayRowId bigint NULL,
        SourceTable nvarchar(80) NOT NULL,
        FirstName nvarchar(100) NULL,
        LastName nvarchar(100) NULL,
        NID nvarchar(20) NULL,
        Sheba nvarchar(40) NULL,
        AccountNumber nvarchar(50) NULL,
        Money bigint NULL,
        SupplyOrCenter nvarchar(200) NULL,
        ErrorText nvarchar(400) NULL,
        Matched bit NOT NULL CONSTRAINT DF_PayedMohebReturn_Matched DEFAULT (0),
        Label nvarchar(80) NOT NULL,
        DisketteRow int NULL,
        FileRow int NULL,
        PartNo int NULL,
        PartRow int NULL,
        PartSize int NULL,
        UploadedAt datetime NOT NULL CONSTRAINT DF_PayedMohebReturn_At DEFAULT (GETDATE()),
        DecisionStatus nvarchar(20) NOT NULL
          CONSTRAINT DF_PayedMohebReturn_DecisionStatus DEFAULT (N'pending'),
        DecisionBy nvarchar(100) NULL
      );
      CREATE INDEX IX_PayedMohebReturn_Tr
        ON ${RETURN_TABLE} (Family, TransactionId, Matched);
    END
    IF COL_LENGTH(N'${RETURN_TABLE}', N'DisketteRow') IS NULL
      ALTER TABLE ${RETURN_TABLE} ADD DisketteRow int NULL;
    IF COL_LENGTH(N'${RETURN_TABLE}', N'FileRow') IS NULL
      ALTER TABLE ${RETURN_TABLE} ADD FileRow int NULL;
    IF COL_LENGTH(N'${RETURN_TABLE}', N'PartNo') IS NULL
      ALTER TABLE ${RETURN_TABLE} ADD PartNo int NULL;
    IF COL_LENGTH(N'${RETURN_TABLE}', N'PartRow') IS NULL
      ALTER TABLE ${RETURN_TABLE} ADD PartRow int NULL;
    IF COL_LENGTH(N'${RETURN_TABLE}', N'PartSize') IS NULL
      ALTER TABLE ${RETURN_TABLE} ADD PartSize int NULL;
    IF COL_LENGTH(N'${RETURN_TABLE}', N'ResolveStatus') IS NULL
      ALTER TABLE ${RETURN_TABLE} ADD ResolveStatus nvarchar(20) NOT NULL
        CONSTRAINT DF_PayedMohebReturn_Resolve DEFAULT (N'open');
    IF COL_LENGTH(N'${RETURN_TABLE}', N'ResolveNote') IS NULL
      ALTER TABLE ${RETURN_TABLE} ADD ResolveNote nvarchar(400) NULL;
    IF COL_LENGTH(N'${RETURN_TABLE}', N'ResolvedBy') IS NULL
      ALTER TABLE ${RETURN_TABLE} ADD ResolvedBy nvarchar(100) NULL;
    IF COL_LENGTH(N'${RETURN_TABLE}', N'ResolvedAt') IS NULL
      ALTER TABLE ${RETURN_TABLE} ADD ResolvedAt datetime2 NULL;
    IF COL_LENGTH(N'${RETURN_TABLE}', N'DecisionStatus') IS NULL
      ALTER TABLE ${RETURN_TABLE} ADD DecisionStatus nvarchar(20) NOT NULL
        CONSTRAINT DF_PayedMohebReturn_DecisionStatus DEFAULT (N'pending');
    IF COL_LENGTH(N'${RETURN_TABLE}', N'DecisionBy') IS NULL
      ALTER TABLE ${RETURN_TABLE} ADD DecisionBy nvarchar(100) NULL;
    IF COL_LENGTH(N'${RETURN_TABLE}', N'RemovedFromTransactionId') IS NULL
      ALTER TABLE ${RETURN_TABLE} ADD RemovedFromTransactionId int NULL;
    IF EXISTS (
      SELECT 1
      FROM sys.columns
      WHERE object_id = OBJECT_ID(N'${RETURN_TABLE}')
        AND name = N'TransactionId'
        AND is_nullable = 0
    )
      ALTER TABLE ${RETURN_TABLE} ALTER COLUMN TransactionId int NULL;
    IF NOT EXISTS (
      SELECT 1 FROM sys.indexes
      WHERE name = N'IX_PayedMohebReturn_RemovedFrom'
        AND object_id = OBJECT_ID(N'${RETURN_TABLE}')
    )
      CREATE INDEX IX_PayedMohebReturn_RemovedFrom
        ON ${RETURN_TABLE} (Family, RemovedFromTransactionId);
  `);
  returnSchemaReadyFor = target;
  for (const key of [...columnExistsCache.keys()]) {
    if (key.includes(`|${RETURN_TABLE}|`)) columnExistsCache.delete(key);
  }
}

/** Create PayedMohebReturn and later columns used by the returns report. */
export async function ensureMohebReturnSchema(): Promise<void> {
  await ensureReturnTable();
}

async function returnTableExists(): Promise<boolean> {
  const pool = await getReadPool();
  const rs = await pool.request().query(`
    SELECT CASE WHEN OBJECT_ID(N'${RETURN_TABLE}', N'U') IS NOT NULL THEN 1 ELSE 0 END AS ok
  `);
  return Number(rs.recordset[0]?.ok) === 1;
}

async function labeledIds(family: MohebFamily, trId: number): Promise<number[]> {
  if (!(await returnTableExists())) return [];
  const decisionFilter = await activeReturnFilter("mr");
  const pool = await getReadPool();
  const rs = await pool
    .request()
    .input("family", sql.NVarChar, family)
    .input("id", sql.Int, trId)
    .query(`
      SELECT PayRowId
      FROM ${RETURN_TABLE} AS mr WITH (NOLOCK)
      WHERE Family = @family
        AND TransactionId = @id
        AND Matched = 1
        AND PayRowId IS NOT NULL
        AND SourceTable LIKE N'%[_]Draft'
        ${decisionFilter}
    `);
  return (rs.recordset as Array<{ PayRowId: number }>)
    .map((r) => Number(r.PayRowId))
    .filter((n) => n > 0);
}

export async function listMohebReturnIds(
  family: MohebFamily,
  trId: number,
): Promise<number[]> {
  if (!Number.isFinite(trId) || trId <= 0) return [];
  return labeledIds(family, trId);
}

function returnMergeKey(row: { payRowId: number | null; sheba: string; nid: string; disketteRow: number | null }) {
  if (row.payRowId && row.payRowId > 0) return `id:${row.payRowId}`;
  if (row.sheba) return `sheba:${shebaKey(row.sheba)}`;
  if (row.nid) return `nid:${nidKey(row.nid)}`;
  if (row.disketteRow) return `row:${row.disketteRow}`;
  return "";
}

async function writeReturnRows(
  family: MohebFamily,
  trId: number,
  sourceTable: string,
  rows: MohebReturnViewRow[],
): Promise<void> {
  await ensureReturnTable();
  const previous = await loadLabeledView(family, trId);
  const merged = new Map<string, MohebReturnViewRow>();
  for (const row of previous) {
    const key = returnMergeKey(row);
    if (key) merged.set(key, row);
  }
  for (const row of rows) {
    const key = returnMergeKey(row);
    if (!key) continue;
    const prev = merged.get(key);
    // A later file must not erase returns saved from an earlier file.
    if (prev?.matched && !row.matched) continue;
    merged.set(
      key,
      prev
        ? {
            ...row,
            decisionStatus: prev.decisionStatus,
            decisionBy: prev.decisionBy,
          }
        : row,
    );
  }
  const nextRows = [...merged.values()];
  const pool = await getWritePool();
  await pool
    .request()
    .input("family", sql.NVarChar, family)
    .input("id", sql.Int, trId)
    .query(`
      DELETE FROM ${RETURN_TABLE}
      WHERE Family = @family AND TransactionId = @id
    `);
  const detachedKeys = new Set<string>();
  const detachedRs = await pool
    .request()
    .input("family", sql.NVarChar, family)
    .input("id", sql.Int, trId)
    .query(`
      SELECT Sheba, NID, Money, ErrorText
      FROM ${RETURN_TABLE} WITH (NOLOCK)
      WHERE Family = @family
        AND TransactionId IS NULL
        AND RemovedFromTransactionId = @id
    `);
  for (const raw of detachedRs.recordset as Array<Record<string, unknown>>) {
    detachedKeys.add(
      `${shebaKey(raw.Sheba)}|${nidKey(raw.NID)}|${raw.Money == null ? "" : Number(raw.Money)}|${String(raw.ErrorText || "")}`,
    );
  }
  rows = nextRows.filter((row) => {
    if (row.matched) return true;
    const key = `${shebaKey(row.sheba)}|${nidKey(row.nid)}|${row.money == null ? "" : Number(row.money)}|${row.errorText || ""}`;
    return !detachedKeys.has(key);
  });

  const sqlText = (value: string | null | undefined) =>
    value ? `N'${String(value).replace(/'/g, "''").slice(0, 400)}'` : "NULL";
  const sqlNum = (value: number | null | undefined) =>
    value == null || !Number.isFinite(Number(value)) ? "NULL" : String(Math.trunc(Number(value)));

  for (let i = 0; i < rows.length; i += 80) {
    const chunk = rows.slice(i, i + 80);
    const values = chunk
      .map((row) => {
        const label = row.matched ? MOHEB_RETURN_LABEL : "تطبیق نشد";
        const attachedId = row.matched ? String(Math.trunc(trId)) : "NULL";
        const removedFrom = row.matched ? "NULL" : String(Math.trunc(trId));
        return `(
          ${sqlText(family)}, ${attachedId}, ${removedFrom}, ${sqlNum(row.payRowId)}, ${sqlText(sourceTable)},
          ${sqlText(row.firstName)}, ${sqlText(row.lastName)}, ${sqlText(row.nid)}, ${sqlText(row.sheba)},
          ${sqlText(row.account)}, ${sqlNum(row.money)}, ${sqlText(row.supplyOrCenter)}, ${sqlText(row.errorText)},
          ${row.matched ? 1 : 0}, ${sqlText(label)},
          ${sqlNum(row.disketteRow)}, ${sqlNum(row.fileRow)}, ${sqlNum(row.partNo)}, ${sqlNum(row.partRow)}, ${sqlNum(row.partSize)},
          ${sqlText(row.decisionStatus || "pending")}, ${sqlText(row.decisionBy)}
        )`;
      })
      .join(",\n");
    const req = pool.request();
    req.timeout = 120_000;
    await req.query(`
      INSERT INTO ${RETURN_TABLE} (
        Family, TransactionId, RemovedFromTransactionId, PayRowId, SourceTable,
        FirstName, LastName, NID, Sheba, AccountNumber, Money,
        SupplyOrCenter, ErrorText, Matched, Label,
        DisketteRow, FileRow, PartNo, PartRow, PartSize,
        DecisionStatus, DecisionBy
      ) VALUES ${values}
    `);
  }
}

async function loadLabeledView(
  family: MohebFamily,
  trId: number,
): Promise<MohebReturnViewRow[]> {
  if (!(await returnTableExists())) return [];
  const hasRowCols = await columnExists(RETURN_TABLE, "DisketteRow");
  const hasResolve = await columnExists(RETURN_TABLE, "ResolveStatus");
  const hasDecision = await columnExists(RETURN_TABLE, "DecisionStatus");
  const hasDecisionBy = await columnExists(RETURN_TABLE, "DecisionBy");
  const pool = await getReadPool();
  const rs = await pool
    .request()
    .input("family", sql.NVarChar, family)
    .input("id", sql.Int, trId)
    .query(`
      SELECT
        Id, PayRowId, FirstName, LastName, NID, Sheba, AccountNumber,
        Money, SupplyOrCenter, ErrorText, Matched, Label
        ${
          hasRowCols
            ? ", DisketteRow, FileRow, PartNo, PartRow, PartSize"
            : ""
        }
        ${hasResolve ? ", ResolveStatus, ResolveNote" : ""}
        ${hasDecision ? ", DecisionStatus" : ""}
        ${hasDecisionBy ? ", DecisionBy" : ""}
      FROM ${RETURN_TABLE} WITH (NOLOCK)
      WHERE Family = @family AND TransactionId = @id
      ORDER BY Id
    `);
  return (rs.recordset as Array<Record<string, unknown>>).map((r, i) => ({
    rowNo: i + 1,
    returnId: Number(r.Id) || null,
    disketteRow: r.DisketteRow == null ? null : Number(r.DisketteRow) || null,
    fileRow: r.FileRow == null ? null : Number(r.FileRow) || null,
    partNo: r.PartNo == null ? null : Number(r.PartNo) || null,
    partRow: r.PartRow == null ? null : Number(r.PartRow) || null,
    partSize: r.PartSize == null ? null : Number(r.PartSize) || null,
    payRowId: r.PayRowId == null ? null : Number(r.PayRowId) || null,
    firstName: String(r.FirstName || ""),
    lastName: String(r.LastName || ""),
    nid: String(r.NID || ""),
    sheba: String(r.Sheba || ""),
    account: String(r.AccountNumber || ""),
    money: r.Money == null ? null : Number(r.Money) || 0,
    supplyOrCenter: String(r.SupplyOrCenter || ""),
    errorText:
      String(r.ErrorText || "").trim() ||
      (r.Matched
        ? "ستون خطا در فایل محب خالی است"
        : "ستون خطا در فایل محب خالی است؛ این ردیف به لیست پرداخت وصل نشد"),
    matched: !!r.Matched,
    label: String(r.Label || ""),
    decisionStatus:
      r.DecisionStatus === "approved" || r.DecisionStatus === "removed"
        ? r.DecisionStatus
        : "pending",
    decisionBy: String(r.DecisionBy || ""),
    resolveStatus: r.ResolveStatus == null ? "open" : String(r.ResolveStatus),
    resolveNote: r.ResolveNote == null ? "" : String(r.ResolveNote),
  }));
}

async function membershipPayTables(
  family: MohebFamily,
  trId: number,
): Promise<string[]> {
  const tables: string[] = [];
  if (family === "mostamari") {
    if (await mostamariDraftHasRows(trId, { force: true })) tables.push(MOSTAMARI_DRAFT);
    if (await mostamariLiveHasRows(trId)) tables.push(MOSTAMARI_LIVE);
    return tables;
  }
  if (await yaraneDraftHasAnyRows(trId)) tables.push(YARANE_DRAFT);
  if (await yaraneLiveHasRows(trId)) tables.push(YARANE_LIVE);
  return tables;
}

function sqlInList(values: string[]): string {
  return values.map((value) => `N'${value.replace(/'/g, "")}'`).join(",");
}

/** Unmatched rows whose sheba, national id, or account is still on this transaction. */
async function unmatchedRowsOnTransaction(
  family: MohebFamily,
  trId: number,
  rows: MohebReturnViewRow[],
): Promise<Set<number>> {
  const belongs = new Set<number>();
  if (!rows.length) return belongs;
  const tables = await membershipPayTables(family, trId);
  if (!tables.length) return belongs;

  const shebas = [...new Set(rows.map((row) => shebaKey(row.sheba)).filter(Boolean))];
  const nids = [...new Set(rows.map((row) => nidKey(row.nid)).filter(Boolean))];
  const accounts = [
    ...new Set(rows.map((row) => digits(row.account)).filter((value) => value.length >= 6)),
  ];
  if (!shebas.length && !nids.length && !accounts.length) return belongs;

  const foundShebas = new Set<string>();
  const foundNids = new Set<string>();
  const foundAccounts = new Set<string>();
  const pool = await getReadPool();
  const mostamariSheba = family === "mostamari" ? await mostamariShebaExpr() : "";
  const shebaPred = shebas.length
    ? family === "yarane"
      ? `OR UPPER(REPLACE(${YARANE_SHEBA_SQL}, N' ', N'')) IN (${sqlInList(shebas)})
         OR UPPER(REPLACE(LTRIM(RTRIM(ISNULL(cntr.Account, N''))), N' ', N'')) IN (${sqlInList(shebas)})
         OR UPPER(REPLACE(LTRIM(RTRIM(ISNULL(cntr.IBN, N''))), N' ', N'')) IN (${sqlInList(shebas)})
         OR UPPER(REPLACE(LTRIM(RTRIM(ISNULL(p.CenterAccount, N''))), N' ', N'')) IN (${sqlInList(shebas)})`
      : `OR UPPER(REPLACE(${mostamariSheba}, N' ', N'')) IN (${sqlInList(shebas)})
         OR UPPER(REPLACE(LTRIM(RTRIM(ISNULL(p.AccountNumber, N''))), N' ', N'')) IN (${sqlInList(shebas)})`
    : "";
  const nidPred = nids.length
    ? family === "yarane"
      ? `OR RIGHT(REPLICATE('0', 10) + REPLACE(LTRIM(RTRIM(ISNULL(per.NID, N''))), N' ', N''), 10) IN (${sqlInList(nids)})
         OR RIGHT(REPLICATE('0', 10) + REPLACE(LTRIM(RTRIM(ISNULL(cntr.NationalId, N''))), N' ', N''), 10) IN (${sqlInList(nids)})`
      : `OR RIGHT(REPLICATE('0', 10) + REPLACE(LTRIM(RTRIM(ISNULL(Person.NID, N''))), N' ', N''), 10) IN (${sqlInList(nids)})
         OR RIGHT(REPLICATE('0', 10) + REPLACE(LTRIM(RTRIM(ISNULL(cp.ReceiverNID, N''))), N' ', N''), 10) IN (${sqlInList(nids)})`
    : "";
  const accPred = accounts.length
    ? family === "yarane"
      ? `OR REPLACE(LTRIM(RTRIM(ISNULL(p.CenterAccount, N''))), N' ', N'') IN (${sqlInList(accounts)})`
      : `OR REPLACE(LTRIM(RTRIM(ISNULL(p.AccountNumber, N''))), N' ', N'') IN (${sqlInList(accounts)})`
    : "";

  for (const payTable of tables) {
    const req = pool.request();
    req.timeout = 120_000;
    req.input("id", sql.Int, trId);
    const rs =
      family === "yarane"
        ? await req.query(`
            SELECT
              ${YARANE_SHEBA_SQL} AS Sheba,
              LTRIM(RTRIM(ISNULL(cntr.Account, N''))) AS CenterAccountRaw,
              LTRIM(RTRIM(ISNULL(cntr.IBN, N''))) AS CenterIbnRaw,
              LTRIM(RTRIM(ISNULL(p.CenterAccount, N''))) AS AccountNumber,
              LTRIM(RTRIM(ISNULL(per.NID, N''))) AS NID,
              LTRIM(RTRIM(ISNULL(cntr.NationalId, N''))) AS NationalId
            FROM ${payTable} AS p WITH (NOLOCK)
            INNER JOIN dbo.Person AS per WITH (NOLOCK) ON per.ID = p.PersonId
            INNER JOIN dbo.Center AS cntr WITH (NOLOCK) ON cntr.CenterId = p.CenterId
            WHERE p.TransactionId = @id
              AND (1 = 0 ${shebaPred} ${nidPred} ${accPred})
          `)
        : await req.query(`
            SELECT
              ${mostamariSheba} AS Sheba,
              LTRIM(RTRIM(ISNULL(p.AccountNumber, N''))) AS AccountNumber,
              LTRIM(RTRIM(ISNULL(Person.NID, N''))) AS NID,
              LTRIM(RTRIM(ISNULL(cp.ReceiverNID, N''))) AS NationalId
            FROM ${payTable} AS p WITH (NOLOCK)
            INNER JOIN dbo.Person WITH (NOLOCK) ON Person.ID = p.PersonId
            OUTER APPLY (
              SELECT TOP (1) cpx.ReceiverNID
              FROM dbo.ContinusPayment AS cpx WITH (NOLOCK)
              WHERE cpx.PersonId = p.PersonId
                AND cpx.ContinusPaymentSupplyLocationId = p.SupplyLocationId
            ) AS cp
            LEFT JOIN dbo.IBN_AccountNumber_Calculate AS i WITH (NOLOCK)
              ON LTRIM(RTRIM(i.AccountNumber)) COLLATE DATABASE_DEFAULT
               = LTRIM(RTRIM(p.AccountNumber)) COLLATE DATABASE_DEFAULT
            WHERE p.TransactionId = @id
              AND (1 = 0 ${shebaPred} ${nidPred} ${accPred})
          `);
    for (const raw of rs.recordset as Array<Record<string, unknown>>) {
      for (const value of [
        raw.Sheba,
        raw.CenterAccountRaw,
        raw.CenterIbnRaw,
        raw.AccountNumber,
      ]) {
        const sheba = shebaKey(value);
        if (sheba) foundShebas.add(sheba);
        const account = digits(value);
        if (account) foundAccounts.add(account);
      }
      const nid = nidKey(raw.NID);
      const nationalId = nidKey(raw.NationalId);
      if (nid) foundNids.add(nid);
      if (nationalId) foundNids.add(nationalId);
    }
  }

  if (family === "yarane") {
    const fixes = await loadShebaDownloadFixes(trId, "yarane");
    for (const fix of fixes.values()) {
      const sheba = shebaKey(fix.sheba);
      const nid = nidKey(fix.nid);
      if (sheba && shebas.includes(sheba)) foundShebas.add(sheba);
      if (nid && nids.includes(nid)) foundNids.add(nid);
    }
  }

  for (const row of rows) {
    if (!row.returnId) continue;
    const sheba = shebaKey(row.sheba);
    const nid = nidKey(row.nid);
    const account = digits(row.account);
    // Yarane Moheb rows join on sheba. A national-id hit alone is not enough,
    // because an 11-digit center id can share its last 10 digits with another id.
    if (sheba) {
      if (foundShebas.has(sheba)) belongs.add(row.returnId);
      continue;
    }
    if ((nid && foundNids.has(nid)) || (account && foundAccounts.has(account))) {
      belongs.add(row.returnId);
    }
  }
  return belongs;
}

/**
 * Unmatched rows that are not on this transaction leave the transaction view.
 * The original transaction id stays in RemovedFromTransactionId for later review.
 */
async function detachUnmatchedMohebReturns(
  family: MohebFamily,
  trId: number,
): Promise<number> {
  if (!Number.isFinite(trId) || trId <= 0) return 0;
  if (!(await returnTableExists())) return 0;
  if (!(await columnExists(RETURN_TABLE, "RemovedFromTransactionId"))) return 0;
  const attached = (await loadLabeledView(family, trId)).filter(
    (row) => !row.matched && row.returnId,
  );
  if (!attached.length) return 0;
  const belongs = await unmatchedRowsOnTransaction(family, trId, attached);
  const detachIds = attached
    .map((row) => row.returnId)
    .filter((id): id is number => !!id && !belongs.has(id));
  if (!detachIds.length) return 0;
  const pool = await getWritePool();
  const rs = await pool
    .request()
    .input("family", sql.NVarChar, family)
    .input("id", sql.Int, trId)
    .query(`
      UPDATE ${RETURN_TABLE}
      SET RemovedFromTransactionId = COALESCE(RemovedFromTransactionId, TransactionId),
          TransactionId = NULL
      WHERE Family = @family
        AND TransactionId = @id
        AND Matched = 0
        AND Id IN (${detachIds.map((id) => Math.trunc(id)).join(",")})
    `);
  return Array.isArray(rs.rowsAffected)
    ? rs.rowsAffected.reduce((a, b) => a + b, 0)
    : 0;
}

async function countSavedMohebReturns(
  family: MohebFamily,
  trId: number,
): Promise<number> {
  if (!(await returnTableExists())) return 0;
  const pool = await getReadPool();
  const rs = await pool
    .request()
    .input("family", sql.NVarChar, family)
    .input("id", sql.Int, trId)
    .query(`
      SELECT COUNT_BIG(*) AS c
      FROM ${RETURN_TABLE} WITH (NOLOCK)
      WHERE Family = @family
        AND TransactionId = @id
        AND Matched = 1
    `);
  return Number(rs.recordset[0]?.c || 0);
}

/** Matched returns that are no longer in the payable list of this transaction. */
async function countMohebExcludedFromPayList(
  family: MohebFamily,
  trId: number,
): Promise<number> {
  const saved = await countSavedMohebReturns(family, trId);
  if (!saved) return 0;
  const active = await countActiveMohebReturns(family, trId);
  if (!active) return 0;
  const liveHas =
    family === "mostamari"
      ? await mostamariLiveHasRows(trId)
      : await yaraneLiveHasRows(trId);
  if (liveHas) {
    const pending = await countLiveMohebMatches(family, trId);
    return Math.max(0, active - pending);
  }
  return active;
}

async function countActiveMohebReturns(
  family: MohebFamily,
  trId: number,
): Promise<number> {
  if (!(await returnTableExists())) return 0;
  const pool = await getReadPool();
  const req = pool.request();
  req.input("family", sql.NVarChar, family);
  req.input("id", sql.Int, trId);
  const activeFilter = await activeReturnFilter("mr");
  const rs = await req.query(`
    SELECT COUNT_BIG(*) AS c
    FROM ${RETURN_TABLE} AS mr WITH (NOLOCK)
    WHERE mr.Family = @family
      AND mr.TransactionId = @id
      AND mr.Matched = 1
      ${activeFilter}
  `);
  return Number(rs.recordset[0]?.c || 0);
}

function mohebSavedMessage(
  trId: number,
  saved: number,
  excluded: number,
  livePending: number,
): string {
  if (!saved) return "هنوز برگشتی محب برای این تراکنش ذخیره نشده است";
  const base =
    `${saved.toLocaleString("fa-IR")} ردیف برگشتی محب برای تراکنش #${trId} ذخیره شد` +
    ` و ${excluded.toLocaleString("fa-IR")} ردیف از لیست پرداخت کنار گذاشته شد`;
  if (livePending > 0) {
    return `${base}. ${livePending.toLocaleString("fa-IR")} ردیف هنوز در جدول اصلی است و فقط پس از تایید شما حذف می‌شود`;
  }
  return base;
}

function contactPart(value: unknown): string {
  const text = String(value ?? "").trim();
  if (!text) return "";
  const lower = text.toLowerCase();
  if (lower === "0" || lower === "-" || lower === "null" || lower === "ندارد") return "";
  if (/^(\d)\1{5,}$/.test(text.replace(/\D/g, "")) && !text.includes("@")) return "";
  return text;
}

function centerIdFromMohebRow(row: MohebReturnViewRow): string {
  const direct = String(row.centerId || "").trim();
  if (direct) return direct;
  const fromTitle = String(row.supplyOrCenter || "").split("·")[0]?.trim() || "";
  return /^\d+$/.test(fromTitle) ? fromTitle : "";
}

async function enrichYaraneMohebRows(
  trId: number,
  rows: MohebReturnViewRow[],
): Promise<void> {
  if (!rows.length) return;
  const marks = await loadShebaReviewMarks(trId, "yarane");
  let payTable = "";
  try {
    payTable = await resolveCompareTable("yarane", trId);
  } catch {
    payTable = "";
  }
  const pool = await getReadPool();
  const centers = new Map<
    string,
    {
      title: string;
      province: string;
      tel: string;
      address: string;
      email: string;
      nid: string;
      shebas: string[];
    }
  >();
  const payIds = [
    ...new Set(rows.map((row) => Number(row.payRowId) || 0).filter((id) => id > 0)),
  ];
  if (payIds.length) {
    const idList = payIds.join(",");
    const payReq = pool.request();
    payReq.timeout = 120_000;
    payReq.input("id", sql.Int, trId);
    const payRs = await payReq.query(`
      SELECT Id, CONVERT(nvarchar(20), CenterId) AS CenterId, 0 AS Src
      FROM dbo.PayedMakeOvers_Draft WITH (NOLOCK)
      WHERE TransactionId = @id AND Id IN (${idList})
      UNION ALL
      SELECT Id, CONVERT(nvarchar(20), CenterId) AS CenterId, 1 AS Src
      FROM dbo.PayedMakeOvers WITH (NOLOCK)
      WHERE TransactionId = @id AND Id IN (${idList})
      ORDER BY Src
    `);
    const centerByPayId = new Map<number, string>();
    for (const item of payRs.recordset as Array<Record<string, unknown>>) {
      const payId = Number(item.Id) || 0;
      const centerId = String(item.CenterId ?? "").trim();
      if (payId > 0 && centerId && !centerByPayId.has(payId)) {
        centerByPayId.set(payId, centerId);
      }
    }
    for (const row of rows) {
      const payId = Number(row.payRowId) || 0;
      const centerId = payId ? centerByPayId.get(payId) : "";
      if (centerId) row.centerId = centerId;
    }
  }
  const titleRows = rows.filter((row) => !centerIdFromMohebRow(row));
  const titles = [
    ...new Set(
      titleRows
        .map((row) => String(row.supplyOrCenter || "").trim())
        .filter((title) => title && !/^\d+$/.test(title)),
    ),
  ];
  if (titles.length) {
    const titleReq = pool.request();
    titleReq.timeout = 120_000;
    const titleRs = await titleReq.query(`
      SELECT
        CONVERT(nvarchar(20), cntr.CenterId) AS CenterId,
        LTRIM(RTRIM(ISNULL(cntr.CenterTitle, N''))) AS CenterTitle
      FROM dbo.Center AS cntr WITH (NOLOCK)
      WHERE LTRIM(RTRIM(ISNULL(cntr.CenterTitle, N''))) IN (${titles
        .map((title) => `N'${title.replace(/'/g, "''")}'`)
        .join(",")})
    `);
    const idsByTitle = new Map<string, string[]>();
    for (const item of titleRs.recordset as Array<Record<string, unknown>>) {
      const title = String(item.CenterTitle ?? "").trim();
      const centerId = String(item.CenterId ?? "").trim();
      if (!title || !centerId) continue;
      const list = idsByTitle.get(title) || [];
      list.push(centerId);
      idsByTitle.set(title, list);
    }
    for (const row of titleRows) {
      const title = String(row.supplyOrCenter || "").trim();
      const hits = idsByTitle.get(title) || [];
      if (hits.length === 1) row.centerId = hits[0];
    }
  }
  const shebaRows = rows.filter((row) => !centerIdFromMohebRow(row));
  const shebas = [
    ...new Set(shebaRows.map((row) => shebaKey(row.sheba || row.account)).filter(Boolean)),
  ];
  if (shebas.length) {
    const shebaReq = pool.request();
    shebaReq.timeout = 120_000;
    shebaReq.input("id", sql.Int, trId);
    const shebaPred = `(
      UPPER(REPLACE(${YARANE_SHEBA_SQL}, N' ', N'')) IN (${sqlInList(shebas)})
      OR UPPER(REPLACE(LTRIM(RTRIM(ISNULL(cntr.Account, N''))), N' ', N'')) IN (${sqlInList(shebas)})
      OR UPPER(REPLACE(LTRIM(RTRIM(ISNULL(cntr.IBN, N''))), N' ', N'')) IN (${sqlInList(shebas)})
      OR UPPER(REPLACE(LTRIM(RTRIM(ISNULL(p.CenterAccount, N''))), N' ', N'')) IN (${sqlInList(shebas)})
    )`;
    const shebaRs = await shebaReq.query(`
      SELECT
        CONVERT(nvarchar(20), cntr.CenterId) AS CenterId,
        LTRIM(RTRIM(ISNULL(cntr.CenterTitle, N''))) AS CenterTitle,
        LTRIM(RTRIM(ISNULL(pr.ProvinceTitle, N''))) AS Province,
        ${YARANE_SHEBA_SQL} AS Sheba,
        LTRIM(RTRIM(ISNULL(cntr.Account, N''))) AS Account,
        LTRIM(RTRIM(ISNULL(cntr.IBN, N''))) AS IBN,
        LTRIM(RTRIM(ISNULL(p.CenterAccount, N''))) AS CenterAccount,
        SUM(CONVERT(bigint, ISNULL(p.UniverseSubsidy, 0))) AS Money
      FROM dbo.PayedMakeOvers_Draft AS p WITH (NOLOCK)
      INNER JOIN dbo.Center AS cntr WITH (NOLOCK) ON cntr.CenterId = p.CenterId
      LEFT JOIN dbo.City AS cit WITH (NOLOCK) ON cit.CityId = cntr.CityID
      LEFT JOIN dbo.Province AS pr WITH (NOLOCK) ON pr.ProvinceId = cit.ProvinceId
      WHERE p.TransactionId = @id AND ${shebaPred}
      GROUP BY
        cntr.CenterId, cntr.CenterTitle, pr.ProvinceTitle,
        cntr.Account, cntr.IBN, p.CenterAccount
      UNION ALL
      SELECT
        CONVERT(nvarchar(20), cntr.CenterId) AS CenterId,
        LTRIM(RTRIM(ISNULL(cntr.CenterTitle, N''))) AS CenterTitle,
        LTRIM(RTRIM(ISNULL(pr.ProvinceTitle, N''))) AS Province,
        ${YARANE_SHEBA_SQL} AS Sheba,
        LTRIM(RTRIM(ISNULL(cntr.Account, N''))) AS Account,
        LTRIM(RTRIM(ISNULL(cntr.IBN, N''))) AS IBN,
        LTRIM(RTRIM(ISNULL(p.CenterAccount, N''))) AS CenterAccount,
        SUM(CONVERT(bigint, ISNULL(p.UniverseSubsidy, 0))) AS Money
      FROM dbo.PayedMakeOvers AS p WITH (NOLOCK)
      INNER JOIN dbo.Center AS cntr WITH (NOLOCK) ON cntr.CenterId = p.CenterId
      LEFT JOIN dbo.City AS cit WITH (NOLOCK) ON cit.CityId = cntr.CityID
      LEFT JOIN dbo.Province AS pr WITH (NOLOCK) ON pr.ProvinceId = cit.ProvinceId
      WHERE p.TransactionId = @id AND ${shebaPred}
        AND NOT EXISTS (
          SELECT 1 FROM dbo.PayedMakeOvers_Draft AS d WITH (NOLOCK)
          WHERE d.TransactionId = @id
        )
      GROUP BY
        cntr.CenterId, cntr.CenterTitle, pr.ProvinceTitle,
        cntr.Account, cntr.IBN, p.CenterAccount
    `);
    type ShebaCenterHit = { title: string; province: string; money: number };
    const disketteHits = new Map<string, Map<string, ShebaCenterHit>>();
    const looseHits = new Map<string, Map<string, ShebaCenterHit>>();
    const addHit = (
      bag: Map<string, Map<string, ShebaCenterHit>>,
      key: string,
      centerId: string,
      hit: ShebaCenterHit,
    ) => {
      if (!key || !shebas.includes(key)) return;
      const centersForSheba = bag.get(key) || new Map<string, ShebaCenterHit>();
      const prev = centersForSheba.get(centerId);
      centersForSheba.set(centerId, {
        title: hit.title || prev?.title || "",
        province: hit.province || prev?.province || "",
        money: (prev?.money || 0) + hit.money,
      });
      bag.set(key, centersForSheba);
    };
    for (const item of shebaRs.recordset as Array<Record<string, unknown>>) {
      const centerId = String(item.CenterId ?? "").trim();
      if (!centerId) continue;
      const hit = {
        title: String(item.CenterTitle ?? "").trim(),
        province: String(item.Province ?? "").trim(),
        money: Number(item.Money) || 0,
      };
      addHit(disketteHits, shebaKey(item.Sheba), centerId, hit);
      const looseKeys = new Set(
        [item.Account, item.IBN, item.CenterAccount].map((raw) => shebaKey(raw)).filter(Boolean),
      );
      for (const key of looseKeys) addHit(looseHits, key, centerId, hit);
    }
    for (const row of shebaRows) {
      const key = shebaKey(row.sheba || row.account);
      if (!key) continue;
      const hits = disketteHits.get(key)?.size ? disketteHits.get(key)! : looseHits.get(key);
      if (!hits?.size) continue;
      const money = Number(row.money) || 0;
      const moneyHits = [...hits.entries()].filter(([, hit]) => hit.money === money);
      const chosen =
        hits.size === 1
          ? [...hits.entries()][0]
          : moneyHits.length === 1
            ? moneyHits[0]
            : undefined;
      if (chosen) {
        const [centerId, hit] = chosen;
        row.centerId = centerId;
        if (!String(row.supplyOrCenter || "").trim()) {
          row.supplyOrCenter = hit.title ? `${centerId} · ${hit.title}` : centerId;
        }
        if (hit.province) row.province = hit.province;
        continue;
      }
      const provinces = [
        ...new Set([...hits.values()].map((hit) => hit.province).filter(Boolean)),
      ];
      if (provinces.length === 1) row.province = provinces[0];
    }
  }
  if (payTable) {
    const centerIds = [
      ...new Set(rows.map((row) => centerIdFromMohebRow(row)).filter(Boolean)),
    ];
    const nids = [
      ...new Set(
        rows
          .filter((row) => !centerIdFromMohebRow(row))
          .map((row) => digits(row.nid))
          .filter(Boolean),
      ),
    ];
    const req = pool.request();
    req.timeout = 120_000;
    req.input("id", sql.Int, trId);
    const idPred = centerIds.length
      ? `CONVERT(nvarchar(20), cntr.CenterId) IN (${centerIds
          .map((id) => `N'${id.replace(/'/g, "")}'`)
          .join(",")})`
      : "";
    const nidPred = nids.length
      ? `RIGHT(REPLICATE('0', 10) + REPLACE(LTRIM(RTRIM(ISNULL(cntr.NationalId, N''))), N' ', N''), 10) IN (${nids
          .map((nid) => `N'${nid.replace(/'/g, "")}'`)
          .join(",")})`
      : "";
    const scopePred = [idPred, nidPred].filter(Boolean).join(" OR ");
    const rs = await req.query(`
      SELECT
        CONVERT(nvarchar(20), cntr.CenterId) AS CenterId,
        LTRIM(RTRIM(ISNULL(cntr.CenterTitle, N''))) AS CenterTitle,
        LTRIM(RTRIM(ISNULL(pr.ProvinceTitle, N''))) AS Province,
        LTRIM(RTRIM(ISNULL(cntr.Tel, N''))) AS Tel,
        LTRIM(RTRIM(ISNULL(cntr.Address, N''))) AS Address,
        LTRIM(RTRIM(ISNULL(cntr.Email, N''))) AS Email,
        LTRIM(RTRIM(ISNULL(cntr.NationalId, N''))) AS NationalId,
        LTRIM(RTRIM(ISNULL(cntr.Account, N''))) AS Account,
        LTRIM(RTRIM(ISNULL(cntr.IBN, N''))) AS IBN
      FROM ${payTable} AS p WITH (NOLOCK)
      INNER JOIN dbo.Center AS cntr WITH (NOLOCK) ON cntr.CenterId = p.CenterId
      LEFT JOIN dbo.City AS cit WITH (NOLOCK) ON cit.CityId = cntr.CityID
      LEFT JOIN dbo.Province AS pr WITH (NOLOCK) ON pr.ProvinceId = cit.ProvinceId
      WHERE p.TransactionId = @id
        ${scopePred ? `AND (${scopePred})` : ""}
      GROUP BY
        cntr.CenterId, cntr.CenterTitle, pr.ProvinceTitle, cntr.Tel, cntr.Address, cntr.Email,
        cntr.NationalId, cntr.Account, cntr.IBN
    `);
    for (const row of rs.recordset as Array<Record<string, unknown>>) {
      const id = String(row.CenterId ?? "").trim();
      if (!id) continue;
      centers.set(id, {
        title: contactPart(row.CenterTitle),
        province: contactPart(row.Province),
        tel: contactPart(row.Tel),
        address: contactPart(row.Address),
        email: contactPart(row.Email),
        nid: digits(row.NationalId),
        shebas: [extractSheba(row.Account), extractSheba(row.IBN)].filter(Boolean),
      });
    }
  }
  const missingCenterIds = [
    ...new Set(
      rows
        .map((row) => centerIdFromMohebRow(row))
        .filter((id) => id && !centers.has(id)),
    ),
  ];
  if (missingCenterIds.length) {
    const centerReq = pool.request();
    centerReq.timeout = 120_000;
    const centerRs = await centerReq.query(`
      SELECT
        CONVERT(nvarchar(20), cntr.CenterId) AS CenterId,
        LTRIM(RTRIM(ISNULL(cntr.CenterTitle, N''))) AS CenterTitle,
        LTRIM(RTRIM(ISNULL(pr.ProvinceTitle, N''))) AS Province,
        LTRIM(RTRIM(ISNULL(cntr.Tel, N''))) AS Tel,
        LTRIM(RTRIM(ISNULL(cntr.Address, N''))) AS Address,
        LTRIM(RTRIM(ISNULL(cntr.Email, N''))) AS Email,
        LTRIM(RTRIM(ISNULL(cntr.NationalId, N''))) AS NationalId,
        LTRIM(RTRIM(ISNULL(cntr.Account, N''))) AS Account,
        LTRIM(RTRIM(ISNULL(cntr.IBN, N''))) AS IBN
      FROM dbo.Center AS cntr WITH (NOLOCK)
      LEFT JOIN dbo.City AS cit WITH (NOLOCK) ON cit.CityId = cntr.CityID
      LEFT JOIN dbo.Province AS pr WITH (NOLOCK) ON pr.ProvinceId = cit.ProvinceId
      WHERE CONVERT(nvarchar(20), cntr.CenterId) IN (${missingCenterIds
        .map((id) => `N'${id.replace(/'/g, "")}'`)
        .join(",")})
    `);
    for (const row of centerRs.recordset as Array<Record<string, unknown>>) {
      const id = String(row.CenterId ?? "").trim();
      if (!id || centers.has(id)) continue;
      centers.set(id, {
        title: contactPart(row.CenterTitle),
        province: contactPart(row.Province),
        tel: contactPart(row.Tel),
        address: contactPart(row.Address),
        email: contactPart(row.Email),
        nid: digits(row.NationalId),
        shebas: [extractSheba(row.Account), extractSheba(row.IBN)].filter(Boolean),
      });
    }
  }
  for (const row of rows) {
    let centerId = centerIdFromMohebRow(row);
    if (!centerId && row.nid) {
      const nid = digits(row.nid);
      const sheba = shebaKey(row.sheba);
      const hits = [...centers.entries()].filter(([, center]) => {
        if (center.nid !== nid) return false;
        if (!sheba) return true;
        return center.shebas.includes(sheba) || center.shebas.length === 0;
      });
      if (hits.length === 1) centerId = hits[0]![0];
    }
    const center = centerId ? centers.get(centerId) : undefined;
    row.centerId = centerId;
    row.province = center?.province || row.province || "";
    row.tel = center?.tel || "";
    row.address = center?.address || "";
    row.email = center?.email || "";
    row.reviewStep = centerId ? marks.get(centerId) || "" : "";
    if (centerId && !String(row.supplyOrCenter || "").trim()) {
      row.supplyOrCenter = center?.title ? `${centerId} · ${center.title}` : centerId;
    }
  }
}

/** Saved Moheb rows still waiting for approve, remove, or an unmatched resolve. */
export function mohebRowDetermined(row: {
  matched?: boolean;
  decisionStatus?: string;
  resolveStatus?: string;
}): boolean {
  if (row.decisionStatus === "approved" || row.decisionStatus === "removed") return true;
  return !row.matched && row.resolveStatus === "resolved";
}

export async function countUndeterminedMohebReturns(
  family: MohebFamily,
  trId: number,
): Promise<number> {
  const state = await getMohebReturnState(family, trId);
  return state.rows.filter((row) => !mohebRowDetermined(row)).length;
}

function sayahDigits(value: unknown): string {
  return digits(value);
}

function sayahShebaKey(value: unknown): string {
  return String(value || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

function sayahRowMatchesMoheb(
  family: MohebFamily,
  sayah: { centerId: string; rawNid: string; correctedNid: string; rawSheba: string; correctedSheba: string; downloadSheba: string },
  moheb: MohebReturnViewRow,
): boolean {
  if (family === "yarane" && moheb.centerId && sayah.centerId) {
    return moheb.centerId === sayah.centerId;
  }
  const mohebNid = sayahDigits(moheb.nid);
  const sayahNids = [sayah.rawNid, sayah.correctedNid].map(sayahDigits).filter(Boolean);
  const mohebSheba = sayahShebaKey(moheb.sheba || moheb.account);
  const sayahShebas = [sayah.rawSheba, sayah.correctedSheba, sayah.downloadSheba]
    .map(sayahShebaKey)
    .filter(Boolean);
  const nidHit = !!mohebNid && sayahNids.includes(mohebNid);
  const shebaHit = !!mohebSheba && sayahShebas.includes(mohebSheba);
  if (mohebNid && mohebSheba) return nidHit && shebaHit;
  return nidHit || shebaHit;
}

async function sumSayahFixedPayableMoney(
  family: MohebFamily,
  trId: number,
  payTable: string,
  view: MohebReturnViewRow[],
): Promise<{
  money: number;
  centers: number;
  prevented: number;
  potential: number;
  reduction: number;
}> {
  const empty = { money: 0, centers: 0, prevented: 0, potential: 0, reduction: 0 };
  try {
    const saved = await loadSavedShebaReview(trId, family);
    const matched = view.filter((row) => row.matched);
    const prevented = saved.sayahRows.filter(
      (sayah) => !sayah.stayedMismatch && !matched.some((row) => sayahRowMatchesMoheb(family, sayah, row)),
    );
    const centers = new Set(
      prevented
        .map((row) => String(row.centerId || row.rawNid || row.correctedNid || "").trim())
        .filter(Boolean),
    ).size;
    const potential = matched.length + prevented.length;
    const reduction = potential ? Math.round((prevented.length / potential) * 100) : 0;
    const stats = {
      money: 0,
      centers,
      prevented: prevented.length,
      potential,
      reduction,
    };
    if (!prevented.length) return stats;
    const overlapPred =
      family === "yarane"
        ? await (
            await import("@/lib/lab/persons-with-multiple-supply-id")
          ).yaraneSupply2OverlapExcludeSql(payTable, "p")
        : "";
    const pool = await getReadPool();
    const req = pool.request();
    req.timeout = 120_000;
    req.input("id", sql.Int, trId);
    if (family === "yarane") {
      const centerIds = [
        ...new Set(
          prevented
            .map((row) => Number(row.centerId))
            .filter((n) => Number.isFinite(n) && n > 0),
        ),
      ];
      if (!centerIds.length) return stats;
      const rs = await req.query(`
        SELECT SUM(CONVERT(bigint, ISNULL(p.UniverseSubsidy, 0))) AS money
        FROM ${payTable} AS p WITH (NOLOCK)
        WHERE p.TransactionId = @id
          AND p.CenterId IN (${centerIds.join(",")})
          ${overlapPred}
      `);
      return { ...stats, money: Number(rs.recordset[0]?.money || 0) };
    }
    const nids = [
      ...new Set(
        prevented
          .flatMap((row) => [row.rawNid, row.correctedNid])
          .map((nid) => sayahDigits(nid))
          .filter((nid) => nid.length >= 8 && nid.length <= 12),
      ),
    ];
    if (!nids.length) return stats;
    const rs = await req.query(`
      SELECT SUM(CONVERT(bigint, ISNULL(p.Money, 0))) AS money
      FROM ${payTable} AS p WITH (NOLOCK)
      INNER JOIN dbo.Person AS per WITH (NOLOCK) ON per.ID = p.PersonId
      WHERE p.TransactionId = @id
        AND RIGHT(REPLICATE('0', 10) + REPLACE(REPLACE(LTRIM(RTRIM(ISNULL(per.NID, N''))), N'-', N''), N' ', N''), 10)
          IN (${nids.map((nid) => `N'${nid.slice(-10).padStart(10, "0")}'`).join(",")})
    `);
    return { ...stats, money: Number(rs.recordset[0]?.money || 0) };
  } catch {
    return empty;
  }
}

export async function summarizeMohebApprove(
  family: MohebFamily,
  trId: number,
  rows?: MohebReturnViewRow[],
): Promise<MohebPaySummary> {
  const view = rows ?? (await loadLabeledView(family, trId));
  const unresolved = view.filter((row) => !mohebRowDetermined(row));
  const empty: MohebPaySummary = {
    unresolvedCount: unresolved.length,
    unresolvedMoney: unresolved.reduce((sum, row) => sum + (Number(row.money) || 0), 0),
    excludedRows: 0,
    excludedMoney: 0,
    payableRows: 0,
    payableMoney: 0,
    sayahFixedPayableMoney: 0,
    sayahFixedCenters: 0,
    sayahPrevented: 0,
    sayahPotential: 0,
    sayahReduction: 0,
  };
  try {
    const payTable = await resolveCompareTable(family, trId);
    const excludedPred = await mohebExcludedPaySql(family, payTable, "p");
    const overlapPred =
      family === "yarane"
        ? await (
            await import("@/lib/lab/persons-with-multiple-supply-id")
          ).yaraneSupply2OverlapExcludeSql(payTable, "p")
        : "";
    const moneyExpr =
      family === "yarane"
        ? "SUM(CONVERT(bigint, ISNULL(p.UniverseSubsidy, 0)))"
        : "SUM(CONVERT(bigint, ISNULL(p.Money, 0)))";
    const pool = await getReadPool();
    const req = pool.request();
    req.timeout = 120_000;
    req.input("id", sql.Int, trId);
    const excludedReq = pool.request();
    excludedReq.timeout = 120_000;
    excludedReq.input("id", sql.Int, trId);
    const hasActiveReturn = view.some(
      (row) => row.matched && row.decisionStatus !== "approved",
    );
    const [totals, excluded] = await Promise.all([
      req.query(`
      SELECT
        COUNT_BIG(*) AS totalRows,
        ${moneyExpr} AS totalMoney
      FROM ${payTable} AS p WITH (NOLOCK)
      WHERE p.TransactionId = @id
        ${overlapPred}
    `),
      hasActiveReturn
        ? excludedReq.query(`
      SELECT
        COUNT_BIG(*) AS excludedRows,
        ${moneyExpr} AS excludedMoney
      FROM ${payTable} AS p WITH (NOLOCK)
      WHERE p.TransactionId = @id
        ${overlapPred}
        ${excludedPred}
    `)
        : Promise.resolve({ recordset: [{ excludedRows: 0, excludedMoney: 0 }] }),
    ]);
    const row = totals.recordset[0] || {};
    const excludedRow = excluded.recordset[0] || {};
    const totalRows = Number(row.totalRows || 0);
    const totalMoney = Number(row.totalMoney || 0);
    const excludedRows = Number(excludedRow.excludedRows || 0);
    const excludedMoney = Number(excludedRow.excludedMoney || 0);
    const sayahFixed = await sumSayahFixedPayableMoney(family, trId, payTable, view);
    return {
      ...empty,
      excludedRows,
      excludedMoney,
      payableRows: Math.max(0, totalRows - excludedRows),
      payableMoney: Math.max(0, totalMoney - excludedMoney),
      sayahFixedPayableMoney: sayahFixed.money,
      sayahFixedCenters: sayahFixed.centers,
      sayahPrevented: sayahFixed.prevented,
      sayahPotential: sayahFixed.potential,
      sayahReduction: sayahFixed.reduction,
    };
  } catch {
    return empty;
  }
}

export async function getMohebReturnState(
  family: MohebFamily,
  trId: number,
  opts?: { summary?: boolean },
): Promise<MohebReturnState> {
  if (targetAllowsWrites()) {
    try {
      if (!(await columnExists(RETURN_TABLE, "RemovedFromTransactionId"))) {
        await ensureReturnTable();
      }
      await detachUnmatchedMohebReturns(family, trId);
    } catch (err) {
      console.error("[moheb-return] detach unmatched rows failed", err);
    }
  }
  const rows = await loadLabeledView(family, trId);
  if (family === "yarane") await enrichYaraneMohebRows(trId, rows);
  const saved = rows.filter((r) => r.matched).length;
  const includeSummary = opts?.summary !== false;
  const [livePending, excluded, paySummary] = await Promise.all([
    countLiveMohebMatches(family, trId),
    countMohebExcludedFromPayList(family, trId),
    includeSummary
      ? summarizeMohebApprove(family, trId, rows)
      : Promise.resolve(undefined),
  ]);
  return {
    ok: true,
    family,
    trId,
    draft: true,
    labeledCount: saved,
    rows,
    livePending,
    paySummary,
    message: mohebSavedMessage(trId, saved, excluded, livePending),
  };
}

async function mapMatchesToDraft(
  family: MohebFamily,
  trId: number,
  sourceTable: string,
  matches: Array<Candidate | null>,
): Promise<Array<Candidate | null>> {
  const draftTableName = draftTable(family);
  if (sourceTable === draftTableName) return matches;
  const draftHas =
    family === "mostamari"
      ? await mostamariDraftHasRows(trId, { force: true })
      : await yaraneDraftHasAnyRows(trId);
  if (!draftHas) return matches;

  const pool = await getReadPool();
  const req = pool.request();
  req.timeout = 120_000;
  req.input("id", sql.Int, trId);
  const rs =
    family === "mostamari"
      ? await req.query(`
          SELECT Id, PersonId, SupplyLocationId, AccountNumber, Money
          FROM ${MOSTAMARI_DRAFT} WITH (NOLOCK)
          WHERE TransactionId = @id
        `)
      : await req.query(`
          SELECT Id, PersonId, CenterId AS SupplyLocationId, CenterAccount AS AccountNumber,
            UniverseSubsidy AS Money
          FROM ${YARANE_DRAFT} WITH (NOLOCK)
          WHERE TransactionId = @id
        `);

  const byKey = new Map<string, number[]>();
  const byPersonSupply = new Map<string, number[]>();
  for (const r of rs.recordset as Array<Record<string, unknown>>) {
    const person = Number(r.PersonId) || 0;
    const supply = String(r.SupplyLocationId ?? "");
    const key = [person, supply, digits(r.AccountNumber), String(Number(r.Money) || 0)].join("|");
    const list = byKey.get(key) || [];
    list.push(Number(r.Id) || 0);
    byKey.set(key, list);
    const loose = `${person}|${supply}`;
    const looseList = byPersonSupply.get(loose) || [];
    looseList.push(Number(r.Id) || 0);
    byPersonSupply.set(loose, looseList);
  }

  return matches.map((match) => {
    if (!match) return null;
    const key = [
      match.personId,
      match.supplyOrCenterId,
      match.account,
      String(match.money || 0),
    ].join("|");
    const ids = byKey.get(key) || [];
    const looseIds = byPersonSupply.get(`${match.personId}|${match.supplyOrCenterId}`) || [];
    const draftId = ids.length === 1 ? ids[0] : looseIds.length === 1 ? looseIds[0] : 0;
    if (!draftId) return match;
    return { ...match, payRowId: draftId };
  });
}

export async function applyMohebErrorFile(opts: {
  family: MohebFamily;
  trId: number;
  file?: Buffer;
  files?: Buffer[];
  fileNames?: string[];
  partSize?: number;
  partNo?: number;
  ibnScope?: MostamariExportIbnScope;
  nationScope?: MostamariExportNationScope;
  /** preview joins only. save writes matched draft rows to PayedMohebReturn. */
  save?: boolean;
}): Promise<MohebReturnState> {
  const { family, trId } = opts;
  const files = (opts.files?.length ? opts.files : opts.file ? [opts.file] : []).filter(
    (buf) => buf.length > 0,
  );
  if (!files.length) throw new Error("فایل اکسل محب را انتخاب کنید");
  if (!Number.isFinite(trId) || trId <= 0) throw new Error("TransactionId نامعتبر");
  const { loadDiskettePartitionKeys, partFromFilename, assignMohebParts, markMohebPartsRejected } =
    await import("@/lib/lab/diskette-partition");
  const storedPartition = await loadDiskettePartitionKeys(family, trId).catch(() => null);
  const { loadMohebPartSize } = await import("@/lib/lab/moheb-part-size");
  const configuredPartSize = await loadMohebPartSize();
  const partSize = Math.max(
    0,
    Math.floor(Number(storedPartition?.partSize || configuredPartSize) || 0),
  );
  const partNo = Math.max(0, Math.floor(Number(opts.partNo) || 0));
  const joinOpts: DisketteJoinOpts = {
    partSize,
    partNo: partSize > 0 ? partNo : 0,
    ibnScope: opts.ibnScope || "all",
    nationScope: opts.nationScope || "all",
  };
  const sourceTable = await resolveCompareTable(family, trId);
  const parsed = files.flatMap((buf, index) => {
    const hint = partFromFilename(opts.fileNames?.[index] || "") || (files.length === 1 ? partNo : 0);
    return parseErrorWorkbook(buf).map((row) => ({ ...row, partHint: hint || undefined }));
  });
  const deduped = dedupeErrorRows(parsed, family);
  const errors = deduped.rows;

  const disketteRows =
    family === "mostamari"
      ? await loadMostamariDisketteAll(trId, sourceTable, joinOpts)
      : await loadYaraneDisketteAll(trId, sourceTable, joinOpts);
  const byRow = new Map<number, Candidate>();
  const bySheba = new Map<string, Candidate[]>();
  const centerSum = new Map<string, number>();
  const centerRep = new Map<string, Candidate>();
  const centerExcelRow = new Map<string, number>();
  for (const row of disketteRows) {
    if (row.disketteRow) byRow.set(row.disketteRow, row);
    if (family === "yarane") {
      centerSum.set(
        row.supplyOrCenterId,
        (centerSum.get(row.supplyOrCenterId) || 0) + (row.money || 0),
      );
      if (!centerRep.has(row.supplyOrCenterId)) centerRep.set(row.supplyOrCenterId, row);
    }
    const keys =
      family === "yarane" && row.shebas?.length
        ? row.shebas
        : [candidateSheba(row)].filter(Boolean);
    for (const sheba of keys) {
      const list = bySheba.get(sheba) || [];
      list.push(row);
      bySheba.set(sheba, list);
    }
  }
  if (family === "yarane") {
    const centerIds = [...centerRep.keys()].sort(
      (a, b) => Number(a) - Number(b) || a.localeCompare(b),
    );
    // دیسکت محب یارانه با سربرگ در سطر ۱ و مراکز به ترتیب CenterId است.
    centerIds.forEach((id, index) => centerExcelRow.set(id, index + 2));
  }
  const fileShebas = [...new Set(errors.map((err) => err.sheba).filter(Boolean))];
  const diskShebas = new Set(bySheba.keys());
  if (fileShebas.length && diskShebas.size) {
    const overlap = fileShebas.filter((sheba) => diskShebas.has(sheba)).length;
    if (overlap === 0) {
      throw new Error(
        "هیچ شبای فایل محب در دیسکت این تراکنش نیست. فایل مربوط به تراکنش دیگری است.",
      );
    }
  }
  const headerOffset = detectHeaderOffset(
    errors,
    byRow,
    joinOpts.partSize,
    joinOpts.partNo,
  );

  const rawMatches: Array<Candidate | null> = [];
  const resolvedRows: Array<{
    err: ParsedErrorRow;
    match: Candidate | null;
    disketteRow: number | null;
  }> = [];
  const used = new Set<number>();

  for (const err of errors) {
    let match: Candidate | null = null;
    let disketteRow: number | null = null;
    // Payment rows are joined on the preprocessed sheba. Row number is only a fallback
    // when the Moheb file has no sheba at all.
    if (family === "yarane" && err.sheba) {
      const hits = bySheba.get(err.sheba) || [];
      let centers = [...new Set(hits.map((hit) => hit.supplyOrCenterId).filter(Boolean))];
      if (err.nid) {
        const nidCenters = centers.filter((id) => {
          const rep = centerRep.get(id);
          return (
            !!rep &&
            (nidKey(rep.receiverNid) === err.nid || nidKey(rep.nid) === err.nid)
          );
        });
        if (nidCenters.length) centers = nidCenters;
      }
      if (err.money != null) {
        const moneyCenters = centers.filter((id) => centerSum.get(id) === err.money);
        if (moneyCenters.length) centers = moneyCenters;
      }
      if (err.disketteRow) {
        const rowCenters = centers.filter(
          (id) => centerExcelRow.get(id) === err.disketteRow,
        );
        if (rowCenters.length) centers = rowCenters;
      }
      centers = centers.filter((id) => !used.has(Number(id) || 0));
      if (centers.length) {
        for (const id of centers) {
          const rep = centerRep.get(id);
          if (!rep) continue;
          used.add(Number(id) || 0);
          const picked: Candidate = {
            ...rep,
            money: centerSum.get(id) || rep.money,
            firstName: rep.supplyOrCenter || rep.firstName,
            lastName: "",
            supplyOrCenter: `${id} · ${rep.supplyOrCenter || ""}`.trim(),
          };
          rawMatches.push(picked);
          resolvedRows.push({
            err,
            match: picked,
            disketteRow: err.disketteRow || centerExcelRow.get(id) || rep.disketteRow,
          });
        }
        continue;
      }
    } else if (err.sheba) {
      const hits = (bySheba.get(err.sheba) || []).filter(
        (hit) =>
          !used.has(hit.payRowId) &&
          (err.money == null || !hit.money || hit.money === err.money),
      );
      if (hits.length === 1) {
        match = hits[0]!;
      } else if (hits.length > 1 && err.nid) {
        const nidHits = hits.filter(
          (hit) => nidKey(hit.receiverNid) === err.nid || nidKey(hit.nid) === err.nid,
        );
        if (nidHits.length === 1) match = nidHits[0]!;
      }
      if (match) disketteRow = match.disketteRow;
    } else if (err.disketteRow) {
      const dataRow = err.disketteRow + headerOffset;
      if (dataRow > 0) {
        disketteRow = globalRowFromFile(
          dataRow,
          joinOpts.partSize,
          joinOpts.partNo,
        );
        const hit = byRow.get(disketteRow);
        if (rowJoinAccepts(err, hit) && hit && !used.has(hit.payRowId)) match = hit;
      }
    }
    if (match) used.add(match.payRowId);
    rawMatches.push(match);
    resolvedRows.push({ err, match, disketteRow });
  }

  const storeTable = sourceTable.endsWith("_Draft") ? sourceTable : draftTable(family);
  const assignedParts = assignMohebParts(
    resolvedRows.map((item) => ({
      disketteRow: item.err.disketteRow,
      sheba: item.err.sheba || item.match?.sheba || "",
      partHint: item.err.partHint,
    })),
    storedPartition,
  );
  const rows: MohebReturnViewRow[] = resolvedRows.map((p, i) => {
    const match = p.match;
    const disketteRow = p.disketteRow;
    const assigned = assignedParts[i];
    const part = assigned?.partNo
      ? { partNo: assigned.partNo, partRow: assigned.partRow }
      : disketteRow
        ? partitionOf(disketteRow, partSize)
        : { partNo: null, partRow: null };
    const nameParts = (p.err.name || "").split(/\s+/).filter(Boolean);
    return {
      rowNo: i + 1,
      returnId: null,
      disketteRow,
      fileRow: p.err.disketteRow,
      partNo: part.partNo,
      partRow: part.partRow,
      partSize: partSize || null,
      payRowId: match?.payRowId ?? null,
      firstName: match?.firstName || nameParts[0] || "",
      lastName: match?.lastName || nameParts.slice(1).join(" ") || "",
      nid: match?.receiverNid || match?.nid || p.err.nid,
      sheba: p.err.sheba || match?.sheba || "",
      account: match?.account || p.err.account,
      money: match?.money ?? p.err.money,
      supplyOrCenter: match?.supplyOrCenter || "",
      centerId: match?.supplyOrCenterId || "",
      errorText: mohebErrorText(family, p.err.errorText, match, p.err.sheba).slice(0, 400),
      matched: !!match,
      label: match ? MOHEB_RETURN_LABEL : "تطبیق نشد",
      decisionStatus: "pending",
      decisionBy: "",
    };
  });

  let livePending = 0;
  if (opts.save) {
    const mapped = await mapMatchesToDraft(
      family,
      trId,
      sourceTable,
      resolvedRows.map((item) => item.match),
    );
    for (let i = 0; i < rows.length; i++) {
      const match = mapped[i];
      if (!match) continue;
      rows[i] = {
        ...rows[i]!,
        payRowId: match.payRowId,
        matched: true,
        label: MOHEB_RETURN_LABEL,
      };
    }
    await writeReturnRows(family, trId, storeTable, rows);
    const rejected = rows
      .map((row) => Number(row.partNo) || 0)
      .filter((part) => part >= 1);
    if (rejected.length) await markMohebPartsRejected(family, trId, rejected);
  }

  if (family === "yarane") await enrichYaraneMohebRows(trId, rows);
  const labeledCount = rows.filter((r) => r.matched).length;
  const sourceFa = sourceTable.endsWith("_Draft") ? "پیش‌نویس" : "جدول اصلی";
  if (opts.save) {
    const state = await getMohebReturnState(family, trId);
    return {
      ...state,
      draft: sourceTable.endsWith("_Draft"),
    };
  }
  return {
    ok: true,
    family,
    trId,
    draft: sourceTable.endsWith("_Draft"),
    labeledCount,
    rows,
    livePending,
    message:
      family === "yarane"
        ? (() => {
            const matchedCenters = new Set(
              rows.filter((row) => row.matched).map((row) => row.supplyOrCenter),
            ).size;
            const unmatched = rows.filter((row) => !row.matched).length;
            const changed = rows.filter(
              (row) => row.matched && row.errorText.includes("فرق دارد"),
            ).length;
            const same = rows.filter(
              (row) => row.matched && row.errorText.includes("همان شبای دانلود"),
            ).length;
            return `${matchedCenters.toLocaleString("fa-IR")} مرکز ${sourceFa} با فایل محب پیدا شد. ${unmatched.toLocaleString("fa-IR")} ردیف فایل وصل نشد. ${changed.toLocaleString("fa-IR")} مرکز شبای ردشده با شبای دانلود فعلی فرق دارد. ${same.toLocaleString("fa-IR")} مرکز هنوز همان شبای ردشده را دارد. ${deduped.removed.toLocaleString("fa-IR")} ردیف تکراری حذف شد`;
          })()
        : `${labeledCount.toLocaleString("fa-IR")} ردیف نامنطبق از ${sourceFa} با شماره شبا پیدا شد. ${(disketteRows.length - labeledCount).toLocaleString("fa-IR")} ردیف ${sourceFa} با فایل محب مغایرت ندارد. ${deduped.removed.toLocaleString("fa-IR")} ردیف تکراری حذف شد`,
  };
}

/** How many saved Moheb returns still have a unique or repeated row in the main table. */
export async function countLiveMohebMatches(
  family: MohebFamily,
  trId: number,
): Promise<number> {
  if (!Number.isFinite(trId) || trId <= 0) return 0;
  if (!(await returnTableExists())) return 0;
  const liveHas =
    family === "mostamari"
      ? await mostamariLiveHasRows(trId)
      : await yaraneLiveHasRows(trId);
  if (!liveHas) return 0;
  const pool = await getReadPool();
  const req = pool.request();
  req.timeout = 60_000;
  req.input("family", sql.NVarChar, family);
  req.input("id", sql.Int, trId);
  const draft = draftTable(family);
  const live = family === "mostamari" ? MOSTAMARI_LIVE : YARANE_LIVE;
  const draftMatch =
    family === "mostamari"
      ? `EXISTS (
          SELECT 1
          FROM ${draft} AS d WITH (NOLOCK)
          INNER JOIN ${live} AS l WITH (NOLOCK)
            ON l.TransactionId = d.TransactionId
           AND l.PersonId = d.PersonId
           AND l.SupplyLocationId = d.SupplyLocationId
           AND LTRIM(RTRIM(ISNULL(l.AccountNumber, N''))) = LTRIM(RTRIM(ISNULL(d.AccountNumber, N'')))
           AND ISNULL(l.Money, 0) = ISNULL(d.Money, 0)
          WHERE mr.SourceTable LIKE N'%[_]Draft'
            AND d.Id = mr.PayRowId AND d.TransactionId = mr.TransactionId
        )`
      : `EXISTS (
          SELECT 1
          FROM ${draft} AS d WITH (NOLOCK)
          INNER JOIN ${live} AS l WITH (NOLOCK)
            ON l.TransactionId = d.TransactionId
           AND l.CenterId = d.CenterId
          WHERE mr.SourceTable LIKE N'%[_]Draft'
            AND d.Id = mr.PayRowId AND d.TransactionId = mr.TransactionId
        )`;
  const activeFilter = await activeReturnFilter("mr");
  const rs = await req.query(`
    SELECT COUNT_BIG(*) AS c
    FROM ${RETURN_TABLE} AS mr WITH (NOLOCK)
    WHERE mr.Family = @family
      AND mr.TransactionId = @id
      AND mr.Matched = 1
      AND mr.PayRowId IS NOT NULL
      AND (
        (${draftMatch})
        OR (
          mr.SourceTable = N'${live}'
          AND EXISTS (
            SELECT 1 FROM ${live} AS l WITH (NOLOCK)
            WHERE l.Id = mr.PayRowId
              AND l.TransactionId = mr.TransactionId
          )
        )
      )
      ${activeFilter}
  `);
  return Number(rs.recordset[0]?.c || 0);
}

export async function decideMohebReturnRow(opts: {
  family: MohebFamily;
  trId: number;
  returnId: number;
  decision: "approved" | "removed";
  actor: string;
}): Promise<{ affected: number; message: string }> {
  const trId = Math.floor(Number(opts.trId));
  const returnId = Math.floor(Number(opts.returnId));
  if (!Number.isFinite(trId) || trId <= 0) throw new Error("شماره تراکنش نامعتبر است");
  if (!Number.isFinite(returnId) || returnId <= 0) throw new Error("شناسه برگشتی نامعتبر است");
  if (!targetAllowsWrites()) throw new Error("ثبت اقدام برگشتی محب روی این پایگاه مجاز نیست");
  await ensureMohebReturnSchema();

  const liveHas =
    opts.family === "mostamari"
      ? await mostamariLiveHasRows(trId)
      : await yaraneLiveHasRows(trId);

  const pool = await getWritePool();
  const found = await pool
    .request()
    .input("returnId", sql.BigInt, returnId)
    .input("family", sql.NVarChar, opts.family)
    .input("trId", sql.Int, trId)
    .query(`
      SELECT Matched, PayRowId
      FROM ${RETURN_TABLE} WITH (NOLOCK)
      WHERE Id = @returnId AND Family = @family AND TransactionId = @trId
    `);
  const foundRow = found.recordset[0] as
    | { Matched?: boolean; PayRowId?: number | null }
    | undefined;
  if (!foundRow) throw new Error("ردیف برگشتی محب پیدا نشد");

  if (!foundRow.Matched || foundRow.PayRowId == null) {
    await pool
      .request()
      .input("returnId", sql.BigInt, returnId)
      .input("family", sql.NVarChar, opts.family)
      .input("trId", sql.Int, trId)
      .input("decision", sql.NVarChar, opts.decision)
      .input("actor", sql.NVarChar, String(opts.actor || "").slice(0, 100))
      .query(`
        UPDATE ${RETURN_TABLE}
        SET DecisionStatus = @decision, DecisionBy = @actor
        WHERE Id = @returnId AND Family = @family AND TransactionId = @trId
      `);
    return {
      affected: 0,
      message:
        opts.decision === "approved"
          ? "ردیف رفع شد. این برگشتی به لیست پرداخت وصل نیست و خطای محب نگه داشته شد"
          : "ردیف از پرداخت حذف شد و خطای محب در سابقه ماند",
    };
  }

  const req = pool.request();
  req.timeout = 180_000;
  req.input("returnId", sql.BigInt, returnId);
  req.input("family", sql.NVarChar, opts.family);
  req.input("trId", sql.Int, trId);
  req.input("decision", sql.NVarChar, opts.decision);
  req.input("actor", sql.NVarChar, String(opts.actor || "").slice(0, 100));
  req.input("writeLive", sql.Bit, liveHas ? 1 : 0);

  let actionSql: string;
  if (opts.family === "yarane") {
    const { yaraneDraftPromoteExcludeSql } = await import(
      "@/lib/lab/persons-with-multiple-supply-id"
    );
    const overlapExclude = await yaraneDraftPromoteExcludeSql();
    actionSql = `
      DECLARE @centerId int;
      DECLARE @fromDraft bit = 0;
      IF @sourceTable LIKE N'%[_]Draft'
        AND EXISTS (
          SELECT 1 FROM ${YARANE_DRAFT} WITH (UPDLOCK, HOLDLOCK)
          WHERE Id = @payRowId AND TransactionId = @trId
        )
      BEGIN
        SET @fromDraft = 1;
        SELECT @centerId = CenterId
        FROM ${YARANE_DRAFT} WITH (UPDLOCK, HOLDLOCK)
        WHERE Id = @payRowId AND TransactionId = @trId;
      END
      ELSE
      BEGIN
        SELECT @centerId = CenterId
        FROM ${YARANE_LIVE} WITH (UPDLOCK, HOLDLOCK)
        WHERE Id = @payRowId AND TransactionId = @trId;
      END;
      IF @centerId IS NULL
        THROW 50000, N'ردیف مرکز در پیش‌نویس یا جدول اصلی پیدا نشد', 1;

      IF @decision = N'approved'
      BEGIN
        IF @writeLive = 1 AND @fromDraft = 1
        BEGIN
          INSERT INTO ${YARANE_LIVE} (
            PersonId, UserRegistrarId, RegistrationDateTime,
            MakeOverSupplyLocationId, MakeOverActivityId, FromDate,
            CenterId, Detail, LocalSubsidy, UniverseSubsidy,
            IsNoName, IsSpecial, DefenitionId, Mosharekat,
            TransactionId, NewUniversalSubsidy, Ver, CenterAccount, BankId
          )
          SELECT
            dbo.PayedMakeOvers_Draft.PersonId,
            dbo.PayedMakeOvers_Draft.UserRegistrarId,
            dbo.PayedMakeOvers_Draft.RegistrationDateTime,
            dbo.PayedMakeOvers_Draft.MakeOverSupplyLocationId,
            dbo.PayedMakeOvers_Draft.MakeOverActivityId,
            dbo.PayedMakeOvers_Draft.FromDate,
            dbo.PayedMakeOvers_Draft.CenterId,
            dbo.PayedMakeOvers_Draft.Detail,
            dbo.PayedMakeOvers_Draft.LocalSubsidy,
            dbo.PayedMakeOvers_Draft.UniverseSubsidy,
            dbo.PayedMakeOvers_Draft.IsNoName,
            dbo.PayedMakeOvers_Draft.IsSpecial,
            dbo.PayedMakeOvers_Draft.DefenitionId,
            dbo.PayedMakeOvers_Draft.Mosharekat,
            dbo.PayedMakeOvers_Draft.TransactionId,
            dbo.PayedMakeOvers_Draft.NewUniversalSubsidy,
            dbo.PayedMakeOvers_Draft.Ver,
            dbo.PayedMakeOvers_Draft.CenterAccount,
            dbo.PayedMakeOvers_Draft.BankId
          FROM ${YARANE_DRAFT} WITH (UPDLOCK, HOLDLOCK)
          WHERE dbo.PayedMakeOvers_Draft.TransactionId = @trId
            AND dbo.PayedMakeOvers_Draft.CenterId = @centerId
            ${overlapExclude}
            AND NOT EXISTS (
              SELECT 1
              FROM ${YARANE_LIVE} AS l WITH (UPDLOCK, HOLDLOCK)
              WHERE l.TransactionId = dbo.PayedMakeOvers_Draft.TransactionId
                AND l.PersonId = dbo.PayedMakeOvers_Draft.PersonId
                AND l.CenterId = dbo.PayedMakeOvers_Draft.CenterId
                AND LTRIM(RTRIM(ISNULL(l.CenterAccount, N''))) =
                    LTRIM(RTRIM(ISNULL(dbo.PayedMakeOvers_Draft.CenterAccount, N'')))
                AND ISNULL(l.UniverseSubsidy, 0) =
                    ISNULL(dbo.PayedMakeOvers_Draft.UniverseSubsidy, 0)
            );
          SET @affected = @@ROWCOUNT;
        END
      END
      ELSE IF @writeLive = 1
      BEGIN
        DELETE FROM ${YARANE_LIVE}
        WHERE TransactionId = @trId AND CenterId = @centerId;
        SET @affected = @@ROWCOUNT;
      END;
    `;
  } else {
    actionSql = `
      DECLARE @fromDraft bit = 0;
      IF @sourceTable LIKE N'%[_]Draft'
        AND EXISTS (
          SELECT 1 FROM ${MOSTAMARI_DRAFT} WITH (UPDLOCK, HOLDLOCK)
          WHERE Id = @payRowId AND TransactionId = @trId
        )
        SET @fromDraft = 1;

      IF @decision = N'approved'
      BEGIN
        IF @writeLive = 1 AND @fromDraft = 1
        BEGIN
          INSERT INTO ${MOSTAMARI_LIVE} (
            PersonId, FamilyCount, SupplyLocationId, BankId,
            AccountNumber, Money, TransactionId, Date, CenterRegistrarId
          )
          SELECT
            d.PersonId, d.FamilyCount, d.SupplyLocationId, d.BankId,
            d.AccountNumber, d.Money, d.TransactionId, d.Date, d.CenterRegistrarId
          FROM ${MOSTAMARI_DRAFT} AS d WITH (UPDLOCK, HOLDLOCK)
          WHERE d.Id = @payRowId AND d.TransactionId = @trId
            AND NOT EXISTS (
              SELECT 1
              FROM ${MOSTAMARI_LIVE} AS l WITH (UPDLOCK, HOLDLOCK)
              WHERE l.TransactionId = d.TransactionId
                AND l.PersonId = d.PersonId
                AND l.SupplyLocationId = d.SupplyLocationId
                AND LTRIM(RTRIM(ISNULL(l.AccountNumber, N''))) =
                    LTRIM(RTRIM(ISNULL(d.AccountNumber, N'')))
                AND ISNULL(l.Money, 0) = ISNULL(d.Money, 0)
            );
          SET @affected = @@ROWCOUNT;
        END
        ELSE IF @writeLive = 1 AND NOT EXISTS (
          SELECT 1 FROM ${MOSTAMARI_LIVE} WITH (UPDLOCK, HOLDLOCK)
          WHERE Id = @payRowId AND TransactionId = @trId
        )
          THROW 50000, N'ردیف پرداخت در پیش‌نویس یا جدول اصلی پیدا نشد', 1;
      END
      ELSE IF @writeLive = 1
      BEGIN
        IF @fromDraft = 1
        BEGIN
          DELETE l
          FROM ${MOSTAMARI_LIVE} AS l
          WHERE l.TransactionId = @trId
            AND EXISTS (
              SELECT 1 FROM ${MOSTAMARI_DRAFT} AS d WITH (UPDLOCK, HOLDLOCK)
              WHERE d.Id = @payRowId AND d.TransactionId = @trId
                AND d.PersonId = l.PersonId
                AND d.SupplyLocationId = l.SupplyLocationId
                AND LTRIM(RTRIM(ISNULL(d.AccountNumber, N''))) =
                    LTRIM(RTRIM(ISNULL(l.AccountNumber, N'')))
                AND ISNULL(d.Money, 0) = ISNULL(l.Money, 0)
            );
        END
        ELSE
        BEGIN
          DELETE FROM ${MOSTAMARI_LIVE}
          WHERE Id = @payRowId AND TransactionId = @trId;
        END;
        SET @affected = @@ROWCOUNT;
      END;
    `;
  }

  const rs = await req.query(`
    SET XACT_ABORT ON;
    BEGIN TRY
      BEGIN TRANSACTION;
      DECLARE @payRowId bigint;
      DECLARE @sourceTable nvarchar(80);
      DECLARE @affected int = 0;
      SELECT @payRowId = PayRowId, @sourceTable = SourceTable
      FROM ${RETURN_TABLE} WITH (UPDLOCK, HOLDLOCK)
      WHERE Id = @returnId
        AND Family = @family
        AND TransactionId = @trId
        AND Matched = 1
        AND PayRowId IS NOT NULL;
      IF @payRowId IS NULL
        THROW 50000, N'ردیف تطبیق‌شده برگشتی محب پیدا نشد', 1;
      ${actionSql}
      UPDATE ${RETURN_TABLE}
      SET DecisionStatus = @decision, DecisionBy = @actor
      WHERE Id = @returnId AND Family = @family AND TransactionId = @trId;
      COMMIT TRANSACTION;
      SELECT @affected AS affected;
    END TRY
    BEGIN CATCH
      IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
      THROW;
    END CATCH;
  `);
  const affected = Number(rs.recordset?.[0]?.affected || 0);
  return {
    affected,
    message:
      opts.decision === "approved"
        ? liveHas
          ? `ردیف رفع شد و ${affected.toLocaleString("fa-IR")} ردیف به جدول اصلی افزوده شد. خطای محب نگه داشته شد`
          : "ردیف رفع شد و در پیش‌نویس و دانلود دیسکت می‌آید. نوشتن جدول اصلی با ارسال حواله محب انجام می‌شود. خطای محب نگه داشته شد"
        : liveHas
          ? `${affected.toLocaleString("fa-IR")} ردیف از پرداخت حذف شد و خطای محب در سابقه ماند`
          : "ردیف از پرداخت حذف شد و خطای محب در سابقه ماند",
  };
}

export async function excludeYarane889RequestedShebas(apply = false) {
  const trId = 889;
  const shebaSql = `UPPER(REPLACE(REPLACE(REPLACE(LTRIM(RTRIM(${YARANE_SHEBA_SQL})), N' ', N''), N'-', N''), N'_', N''))`;
  const targetSheba = `${shebaSql} IN (
    @sheba7601, @digits7601, @legacy7601,
    @sheba0801, @digits0801, @legacy0801
  )`;

  if (!apply) {
    const pool = await getReadPool();
    const req = pool.request();
    req.input("id", sql.Int, trId);
    req.input("sheba7601", sql.NVarChar(26), "IR760130100000000279956290");
    req.input("digits7601", sql.NVarChar(24), "760130100000000279956290");
    req.input("legacy7601", sql.NVarChar(26), "LR760130100000000279956290");
    req.input("sheba0801", sql.NVarChar(26), "IR080130100000000452651270");
    req.input("digits0801", sql.NVarChar(24), "080130100000000452651270");
    req.input("legacy0801", sql.NVarChar(26), "LR080130100000000452651270");
    const rs = await req.query(`
        SELECT
          COUNT_BIG(*) AS excludedRowCount,
          COUNT(DISTINCT p.CenterId) AS excludedCenterCount,
          SUM(CONVERT(decimal(38, 0), ISNULL(p.UniverseSubsidy, 0))) AS excludedSubsidy
        FROM ${YARANE_DRAFT} AS p
        INNER JOIN dbo.Center AS cntr ON cntr.CenterId = p.CenterId
        WHERE p.TransactionId = @id AND ${targetSheba}
    `);
    const row = rs.recordset[0] || {};
    return {
        applied: false as const,
        rowCount: Number(row.excludedRowCount || 0),
        centerCount: Number(row.excludedCenterCount || 0),
        subsidySum: row.excludedSubsidy ?? 0,
    };
  }

  if (!targetAllowsWrites()) {
    throw new Error("حذف ردیف‌های پیش‌نویس روی این پایگاه مجاز نیست");
  }

  const pool = await getWritePool();
  const req = pool.request();
  req.input("id", sql.Int, trId);
  req.input("sheba7601", sql.NVarChar(26), "IR760130100000000279956290");
  req.input("digits7601", sql.NVarChar(24), "760130100000000279956290");
  req.input("legacy7601", sql.NVarChar(26), "LR760130100000000279956290");
  req.input("sheba0801", sql.NVarChar(26), "IR080130100000000452651270");
  req.input("digits0801", sql.NVarChar(24), "080130100000000452651270");
  req.input("legacy0801", sql.NVarChar(26), "LR080130100000000452651270");
  const rs = await req.query(`
    SET XACT_ABORT ON;
    BEGIN TRY
      BEGIN TRANSACTION;

      DECLARE @key2 nvarchar(510);
      DECLARE @txnFound bit = 0;
      SELECT @txnFound = 1, @key2 = Key2
      FROM dbo.MakeOverTransactions WITH (UPDLOCK, HOLDLOCK)
      WHERE Id = @id;
      IF @txnFound = 0
        THROW 50000, N'تراکنش #889 پیدا نشد', 1;
      IF NULLIF(LTRIM(RTRIM(ISNULL(@key2, N''))), N'') IS NOT NULL
         AND LTRIM(RTRIM(@key2)) <> N'0'
        THROW 50000, N'تراکنش قبلاً تایید شده و پیش‌نویس آن قابل تغییر نیست', 1;
      IF EXISTS (
        SELECT 1 FROM ${YARANE_LIVE} WITH (UPDLOCK, HOLDLOCK)
        WHERE TransactionId = @id
      )
        THROW 50000, N'ردیف زنده برای تراکنش وجود دارد؛ حذف پیش‌نویس متوقف شد', 1;

      DECLARE @targets TABLE (
        Id bigint NOT NULL PRIMARY KEY,
        CenterId int NULL,
        UniverseSubsidy decimal(38, 0) NULL
      );
      INSERT INTO @targets (Id, CenterId, UniverseSubsidy)
      SELECT p.Id, p.CenterId,
        CONVERT(decimal(38, 0), ISNULL(p.UniverseSubsidy, 0))
      FROM ${YARANE_DRAFT} AS p WITH (UPDLOCK, HOLDLOCK)
      INNER JOIN dbo.Center AS cntr ON cntr.CenterId = p.CenterId
      WHERE p.TransactionId = @id AND ${targetSheba};

      DECLARE @expected int = (SELECT COUNT(*) FROM @targets);
      DECLARE @centers int = (SELECT COUNT(DISTINCT CenterId) FROM @targets);
      DECLARE @subsidySum decimal(38, 0) =
        (SELECT SUM(UniverseSubsidy) FROM @targets);

      DELETE p
      FROM ${YARANE_DRAFT} AS p
      INNER JOIN @targets AS t ON t.Id = p.Id
      WHERE p.TransactionId = @id;
      DECLARE @deleted int = @@ROWCOUNT;
      IF @deleted <> @expected
        THROW 50000, N'تعداد ردیف‌های حذف‌شده با پیش‌نمایش یکسان نیست', 1;

      COMMIT TRANSACTION;
      SELECT @deleted AS excludedRowCount, @centers AS excludedCenterCount,
        ISNULL(@subsidySum, 0) AS excludedSubsidy;
    END TRY
    BEGIN CATCH
      IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
      THROW;
    END CATCH;
  `);
  const row = rs.recordset[0] || {};
  return {
    applied: true as const,
    rowCount: Number(row.excludedRowCount || 0),
    centerCount: Number(row.excludedCenterCount || 0),
    subsidySum: row.excludedSubsidy ?? 0,
  };
}

export async function excludeSavedMohebFromLive(
  family: MohebFamily,
  trId: number,
): Promise<{ removed: number; skipped: number; message: string }> {
  const corrected = await correctLivePayRowsForMoheb(family, trId);
  const left = await countLiveMohebMatches(family, trId);
  return {
    removed: corrected.removed,
    skipped: corrected.skipped,
    message: corrected.liveHadRows
      ? `${corrected.removed.toLocaleString("fa-IR")} ردیف برگشتی محب از لیست پرداخت جدول اصلی کنار گذاشته شد` +
        (corrected.skipped
          ? ` و ${corrected.skipped.toLocaleString("fa-IR")} ردیف به‌خاطر تطبیق غیریکتا ماند`
          : "") +
        (left ? `؛ ${left.toLocaleString("fa-IR")} ردیف هنوز در جدول اصلی است` : "")
      : "جدول اصلی این تراکنش ردیفی ندارد",
  };
}

/**
 * If the transaction is already in the main pay table, remove only the live
 * rows that uniquely match a saved Moheb return. Draft rows and the return
 * table stay in place. Ambiguous live matches are left untouched.
 */
export async function correctLivePayRowsForMoheb(
  family: MohebFamily,
  trId: number,
): Promise<{ liveHadRows: boolean; removed: number; skipped: number }> {
  if (!Number.isFinite(trId) || trId <= 0) {
    return { liveHadRows: false, removed: 0, skipped: 0 };
  }
  if (!targetAllowsWrites()) {
    throw new Error("اصلاح جدول اصلی برای برگشتی محب روی این پایگاه مجاز نیست");
  }
  const liveHas =
    family === "mostamari"
      ? await mostamariLiveHasRows(trId)
      : await yaraneLiveHasRows(trId);
  if (!liveHas) return { liveHadRows: false, removed: 0, skipped: 0 };

  const pool = await getWritePool();
  const req = pool.request();
  req.timeout = 180_000;
  req.input("family", sql.NVarChar, family);
  req.input("id", sql.Int, trId);
  const activeFilter = await activeReturnFilter("mr");

  const sqlText =
    family === "mostamari"
      ? `
        DECLARE @matched int = (
          SELECT COUNT(*)
          FROM ${RETURN_TABLE} AS mr
          INNER JOIN ${MOSTAMARI_DRAFT} AS d
            ON d.Id = mr.PayRowId AND d.TransactionId = mr.TransactionId
          WHERE mr.Family = @family
            AND mr.TransactionId = @id
            AND mr.Matched = 1
            AND mr.PayRowId IS NOT NULL
            ${activeFilter}
        );
        IF OBJECT_ID('tempdb..#mohebHits') IS NOT NULL DROP TABLE #mohebHits;
        SELECT l.Id,
          COUNT(*) OVER (
            PARTITION BY l.PersonId, l.SupplyLocationId, l.AccountNumber, l.Money
          ) AS liveMatches
        INTO #mohebHits
        FROM ${MOSTAMARI_LIVE} AS l
        WHERE l.TransactionId = @id
          AND EXISTS (
            SELECT 1
            FROM ${RETURN_TABLE} AS mr
            INNER JOIN ${MOSTAMARI_DRAFT} AS d
              ON d.Id = mr.PayRowId AND d.TransactionId = mr.TransactionId
            WHERE mr.Family = @family
              AND mr.TransactionId = @id
              AND mr.Matched = 1
              AND mr.PayRowId IS NOT NULL
              ${activeFilter}
              AND d.PersonId = l.PersonId
              AND d.SupplyLocationId = l.SupplyLocationId
              AND LTRIM(RTRIM(ISNULL(l.AccountNumber, N''))) = LTRIM(RTRIM(ISNULL(d.AccountNumber, N'')))
              AND ISNULL(l.Money, 0) = ISNULL(d.Money, 0)
          );
        DELETE FROM ${MOSTAMARI_LIVE}
        WHERE TransactionId = @id
          AND Id IN (SELECT Id FROM #mohebHits WHERE liveMatches = 1);
        SELECT @@ROWCOUNT AS removed, @matched AS matched,
          (SELECT COUNT(*) FROM #mohebHits WHERE liveMatches > 1) AS ambiguous;
        DROP TABLE #mohebHits;
      `
      : `
        DECLARE @matched int = (
          SELECT COUNT(*)
          FROM ${RETURN_TABLE} AS mr
          INNER JOIN ${YARANE_DRAFT} AS d
            ON d.Id = mr.PayRowId AND d.TransactionId = mr.TransactionId
          WHERE mr.Family = @family
            AND mr.TransactionId = @id
            AND mr.Matched = 1
            AND mr.PayRowId IS NOT NULL
            ${activeFilter}
        );
        IF OBJECT_ID('tempdb..#mohebHits') IS NOT NULL DROP TABLE #mohebHits;
        SELECT l.Id,
          COUNT(*) OVER (
            PARTITION BY l.PersonId, l.CenterId, l.CenterAccount, l.UniverseSubsidy
          ) AS liveMatches
        INTO #mohebHits
        FROM ${YARANE_LIVE} AS l
        WHERE l.TransactionId = @id
          AND EXISTS (
            SELECT 1
            FROM ${RETURN_TABLE} AS mr
            INNER JOIN ${YARANE_DRAFT} AS d
              ON d.Id = mr.PayRowId AND d.TransactionId = mr.TransactionId
            WHERE mr.Family = @family
              AND mr.TransactionId = @id
              AND mr.Matched = 1
              AND mr.PayRowId IS NOT NULL
              ${activeFilter}
              AND d.PersonId = l.PersonId
              AND d.CenterId = l.CenterId
              AND LTRIM(RTRIM(ISNULL(l.CenterAccount, N''))) = LTRIM(RTRIM(ISNULL(d.CenterAccount, N'')))
              AND ISNULL(l.UniverseSubsidy, 0) = ISNULL(d.UniverseSubsidy, 0)
          );
        DELETE FROM ${YARANE_LIVE}
        WHERE TransactionId = @id
          AND Id IN (SELECT Id FROM #mohebHits WHERE liveMatches = 1);
        SELECT @@ROWCOUNT AS removed, @matched AS matched,
          (SELECT COUNT(*) FROM #mohebHits WHERE liveMatches > 1) AS ambiguous;
        DROP TABLE #mohebHits;
      `;

  const rs = await req.query(sqlText);
  const sets = Array.isArray(rs.recordsets) ? rs.recordsets : [rs.recordset];
  const last = [...sets]
    .reverse()
    .find((set) => set?.[0] && Object.prototype.hasOwnProperty.call(set[0], "removed"))?.[0];
  const removed = Number(last?.removed || 0);
  const skipped = Number(last?.ambiguous || 0);

  if (family === "mostamari" && removed > 0) {
    try {
      const { syncMostamariItReceiverNidNew } = await import(
        "@/lib/lab/mostamari-writes"
      );
      await syncMostamariItReceiverNidNew(trId);
    } catch (err) {
      console.error("[moheb-return] IT sync after live correction failed", err);
    }
  }

  return { liveHadRows: true, removed, skipped };
}

export async function deleteMohebReturns(
  family: MohebFamily,
  trId: number,
): Promise<number> {
  if (!Number.isFinite(trId) || trId <= 0) return 0;
  if (!(await returnTableExists())) return 0;
  if (!targetAllowsWrites()) return 0;
  const pool = await getWritePool();
  const hasRemovedFrom = await columnExists(RETURN_TABLE, "RemovedFromTransactionId");
  const rs = await pool
    .request()
    .input("family", sql.NVarChar, family)
    .input("id", sql.Int, trId)
    .query(`
      DELETE FROM ${RETURN_TABLE}
      WHERE Family = @family
        AND (
          TransactionId = @id
          ${
            hasRemovedFrom
              ? "OR (TransactionId IS NULL AND RemovedFromTransactionId = @id)"
              : ""
          }
        )
    `);
  return Array.isArray(rs.rowsAffected)
    ? rs.rowsAffected.reduce((a, b) => a + b, 0)
    : Number(rs.rowsAffected || 0);
}

/** Promote draft → live, skipping rows labeled برگشتی از محب. */
export async function promoteDraftExcludingMoheb(
  family: MohebFamily,
  trId: number,
): Promise<number> {
  const pool = await getWritePool();
  const req = pool.request();
  req.timeout = 600_000;
  req.input("id", sql.BigInt, trId);
  const mohebPred = await mohebReturnDraftFilter(
    family,
    draftTable(family),
    "p",
  );

  if (family === "mostamari") {
    const rs = await req.query(`
      IF EXISTS (SELECT 1 FROM dbo.PayedContinusPayment WITH (NOLOCK) WHERE TransactionId = @id)
        DELETE FROM dbo.PayedContinusPayment WHERE TransactionId = @id;
      INSERT INTO dbo.PayedContinusPayment WITH (TABLOCK) (
        PersonId, FamilyCount, SupplyLocationId, BankId, AccountNumber,
        Money, TransactionId, Date, CenterRegistrarId
      )
      SELECT
        p.PersonId, p.FamilyCount, p.SupplyLocationId, p.BankId, p.AccountNumber,
        p.Money, p.TransactionId, p.Date, p.CenterRegistrarId
      FROM dbo.PayedContinusPayment_Draft AS p WITH (NOLOCK)
      WHERE p.TransactionId = @id
        ${mohebPred};
      SELECT @@ROWCOUNT AS cnt;
    `);
    return Number(rs.recordset?.[0]?.cnt || 0);
  }

  const { yaraneSupply2OverlapExcludeSql } = await import(
    "@/lib/lab/persons-with-multiple-supply-id"
  );
  const overlapPred = await yaraneSupply2OverlapExcludeSql(
    "dbo.PayedMakeOvers_Draft",
    "p",
  );
  const rs = await req.query(`
    INSERT INTO dbo.PayedMakeOvers (
      PersonId, UserRegistrarId, RegistrationDateTime,
      MakeOverSupplyLocationId, MakeOverActivityId, FromDate,
      CenterId, Detail, LocalSubsidy, UniverseSubsidy,
      IsNoName, IsSpecial, DefenitionId, Mosharekat,
      TransactionId, NewUniversalSubsidy, Ver, CenterAccount, BankId
    )
    SELECT
      p.PersonId, p.UserRegistrarId, p.RegistrationDateTime,
      p.MakeOverSupplyLocationId, p.MakeOverActivityId, p.FromDate,
      p.CenterId, p.Detail, p.LocalSubsidy, p.UniverseSubsidy,
      p.IsNoName, p.IsSpecial, p.DefenitionId, p.Mosharekat,
      p.TransactionId, p.NewUniversalSubsidy, p.Ver, p.CenterAccount, p.BankId
    FROM dbo.PayedMakeOvers_Draft AS p WITH (NOLOCK)
    WHERE p.TransactionId = @id
      ${mohebPred}
      ${overlapPred}
      AND NOT EXISTS (
        SELECT 1
        FROM dbo.PayedMakeOvers AS l WITH (UPDLOCK, HOLDLOCK)
        WHERE l.TransactionId = p.TransactionId
          AND l.PersonId = p.PersonId
          AND l.CenterId = p.CenterId
          AND LTRIM(RTRIM(ISNULL(l.CenterAccount, N''))) =
              LTRIM(RTRIM(ISNULL(p.CenterAccount, N'')))
          AND ISNULL(l.UniverseSubsidy, 0) =
              ISNULL(p.UniverseSubsidy, 0)
      );
    SELECT @@ROWCOUNT AS cnt;
  `);
  return Number(rs.recordset?.[0]?.cnt || 0);
}
