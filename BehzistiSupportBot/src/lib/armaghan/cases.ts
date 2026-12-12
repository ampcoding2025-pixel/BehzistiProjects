import sql from "mssql";
import {
  getConfiguredArmaghanDatabaseName,
  getConfiguredArmaghanServerIp,
  listDatabaseConnections,
} from "@/lib/didban-sources";

export type ArmaghanCaseSummary = {
  id: number;
  title: string;
  date: string | null;
  description: string | null;
  registrar: string | null;
  stage: string;
  stageLabel: string;
  payedRows: number;
  supplyCount: number;
  subsidySum: number;
  hasList: boolean;
  hasBank: boolean;
  source: "armaghan" | "unavailable";
  note?: string;
};

type Pool = sql.ConnectionPool;

let poolPromise: Promise<Pool> | null = null;

function filled(value: string | null | undefined) {
  return Boolean(value && String(value).trim());
}

function stageFromFlags(payedRows: number, key2: string | null, key3: string | null) {
  if (filled(key3)) {
    return { stage: "bank", stageLabel: "ارسال به بانک / پایان" };
  }
  if (filled(key2)) {
    return { stage: "list", stageLabel: "تهیه لیست افراد" };
  }
  if (payedRows > 0) {
    return { stage: "calc", stageLabel: "محاسبه انجام‌شده" };
  }
  return { stage: "txn", stageLabel: "ثبت تراکنش" };
}

/** Prefer base64 secrets — plain `$` / `#` passwords get corrupted by Next env expansion. */
function decodeSqlPassword(): string {
  const b64Keys = [
    "ARMAGHAN_SQL_PASSWORD_B64",
    "PAYDISK_SQL_PASSWORD_B64",
  ] as const;
  for (const key of b64Keys) {
    const b64 = String(process.env[key] || "").trim();
    if (!b64) continue;
    try {
      const decoded = Buffer.from(b64, "base64").toString("utf8");
      if (decoded) return decoded;
    } catch {
      /* try next */
    }
  }
  let plain = String(
    process.env.ARMAGHAN_SQL_PASSWORD || process.env.PAYDISK_SQL_PASSWORD || "",
  ).trim();
  plain = plain.replace(/^['"]|['"]$/g, "");
  plain = plain.replace(/\\\$/g, "$").replace(/\$\$/g, "$");
  return plain;
}

function sqlConfig(): sql.config {
  const host = getConfiguredArmaghanServerIp();
  const database = getConfiguredArmaghanDatabaseName();
  const user =
    String(process.env.ARMAGHAN_SQL_USER || process.env.PAYDISK_SQL_USER || "").trim();
  const password = decodeSqlPassword();
  const port = Number(process.env.ARMAGHAN_SQL_PORT || process.env.PAYDISK_SQL_PORT || 1433);
  if (!user || !password) {
    throw new Error(
      "ARMAGHAN_SQL_USER / ARMAGHAN_SQL_PASSWORD_B64 (or PAYDISK_SQL_*) are not configured.",
    );
  }
  return {
    server: host,
    port: Number.isFinite(port) ? port : 1433,
    database,
    user,
    password,
    options: {
      encrypt: process.env.ARMAGHAN_SQL_ENCRYPT === "true",
      trustServerCertificate: process.env.ARMAGHAN_SQL_TRUST_CERT !== "false",
      enableArithAbort: true,
    },
    pool: { max: 3, min: 0, idleTimeoutMillis: 30_000 },
    requestTimeout: 20_000,
    connectionTimeout: 12_000,
  };
}

async function getPool(): Promise<Pool> {
  if (!poolPromise) {
    poolPromise = new sql.ConnectionPool(sqlConfig())
      .connect()
      .catch((err) => {
        poolPromise = null;
        throw err;
      });
  }
  return poolPromise;
}

export async function isArmaghanSourceEnabled(): Promise<boolean> {
  const connections = await listDatabaseConnections();
  const row = connections.find(
    (c) => c.sourceKey === "armaghan" || c.serverIp === "10.1.0.155",
  );
  return !row || row.enabled !== false;
}

function mapRow(row: Record<string, unknown>, source: "armaghan"): ArmaghanCaseSummary {
  const payedRows = Number(row.payedRows || 0);
  const key2 = (row.Key2 as string | null) || null;
  const key3 = (row.Key3 as string | null) || null;
  const stage = stageFromFlags(payedRows, key2, key3);
  const title =
    String(row.Title || "").trim() ||
    String(row.Description || "").trim() ||
    `تراکنش ارمغان ${row.Id}`;
  return {
    id: Number(row.Id),
    title,
    date: row.Date != null ? String(row.Date) : null,
    description: row.Description != null ? String(row.Description) : null,
    registrar: row.Registrar != null ? String(row.Registrar) : null,
    stage: stage.stage,
    stageLabel: stage.stageLabel,
    payedRows,
    supplyCount: Number(row.supplyCount || 0),
    subsidySum: Number(row.subsidySum || 0),
    hasList: filled(key2),
    hasBank: filled(key3),
    source,
  };
}

const CASE_SELECT = `
        t.Id,
        t.Title,
        t.Date,
        t.Description,
        t.Registrar,
        t.Key2,
        t.Key3,
        (
          SELECT COUNT(*) FROM dbo.PayedMakeOvers p WITH (NOLOCK)
          WHERE p.TransactionId = t.Id
        ) AS payedRows,
        (
          SELECT COUNT(DISTINCT p.MakeOverSupplyLocationId)
          FROM dbo.PayedMakeOvers p WITH (NOLOCK)
          WHERE p.TransactionId = t.Id
        ) AS supplyCount,
        (
          SELECT SUM(ISNULL(p.UniverseSubsidy, 0))
          FROM dbo.PayedMakeOvers p WITH (NOLOCK)
          WHERE p.TransactionId = t.Id
        ) AS subsidySum
`;

export type FetchArmaghanSampleOpts = {
  /** Key3 empty → bank not done = still open. */
  openOnly?: boolean;
  /** Random among recent matching rows (not only latest). */
  random?: boolean;
};

/** Latest (or random open) real Armaghan transaction with calculated rows. */
export async function fetchSampleArmaghanCase(
  opts?: FetchArmaghanSampleOpts,
): Promise<ArmaghanCaseSummary> {
  try {
    const pool = await getPool();
    const openOnly = Boolean(opts?.openOnly);
    const random = Boolean(opts?.random);
    const openClause = openOnly
      ? `AND (t.Key3 IS NULL OR LTRIM(RTRIM(t.Key3)) = '')`
      : "";
    const orderClause = random
      ? `ORDER BY NEWID()`
      : `ORDER BY t.Id DESC`;
    const result = await pool.request().query(`
      SELECT TOP 1
        ${CASE_SELECT}
      FROM dbo.MakeOverTransactions t WITH (NOLOCK)
      WHERE EXISTS (
        SELECT 1 FROM dbo.PayedMakeOvers p WITH (NOLOCK)
        WHERE p.TransactionId = t.Id
      )
      ${openClause}
      ${orderClause}
    `);
    const row = result.recordset?.[0] as Record<string, unknown> | undefined;
    if (!row) {
      return {
        id: 0,
        title: "پرونده‌ای یافت نشد",
        date: null,
        description: null,
        registrar: null,
        stage: "none",
        stageLabel: "نامشخص",
        payedRows: 0,
        supplyCount: 0,
        subsidySum: 0,
        hasList: false,
        hasBank: false,
        source: "unavailable",
        note: "در پایگاه ارمغان تراکنش محاسبه‌شده‌ای پیدا نشد.",
      };
    }
    return mapRow(row, "armaghan");
  } catch (error) {
    return {
      id: 0,
      title: "اتصال به ارمغان برقرار نشد",
      date: null,
      description: null,
      registrar: null,
      stage: "none",
      stageLabel: "نامشخص",
      payedRows: 0,
      supplyCount: 0,
      subsidySum: 0,
      hasList: false,
      hasBank: false,
      source: "unavailable",
      note:
        error instanceof Error
          ? error.message
          : "خواندن پایگاه ارمغان ناموفق بود.",
    };
  }
}

export async function fetchArmaghanCaseById(
  id: number,
): Promise<ArmaghanCaseSummary | null> {
  if (!Number.isFinite(id) || id <= 0) return null;
  try {
    const pool = await getPool();
    const req = pool.request();
    req.input("id", sql.BigInt, id);
    const result = await req.query(`
      SELECT
        t.Id,
        t.Title,
        t.Date,
        t.Description,
        t.Registrar,
        t.Key2,
        t.Key3,
        (
          SELECT COUNT(*) FROM dbo.PayedMakeOvers p WITH (NOLOCK)
          WHERE p.TransactionId = t.Id
        ) AS payedRows,
        (
          SELECT COUNT(DISTINCT p.MakeOverSupplyLocationId)
          FROM dbo.PayedMakeOvers p WITH (NOLOCK)
          WHERE p.TransactionId = t.Id
        ) AS supplyCount,
        (
          SELECT SUM(ISNULL(p.UniverseSubsidy, 0))
          FROM dbo.PayedMakeOvers p WITH (NOLOCK)
          WHERE p.TransactionId = t.Id
        ) AS subsidySum
      FROM dbo.MakeOverTransactions t WITH (NOLOCK)
      WHERE t.Id = @id
    `);
    const row = result.recordset?.[0] as Record<string, unknown> | undefined;
    if (!row) return null;
    return mapRow(row, "armaghan");
  } catch (error) {
    return {
      id,
      title: `تراکنش ${id}`,
      date: null,
      description: null,
      registrar: null,
      stage: "none",
      stageLabel: "نامشخص",
      payedRows: 0,
      supplyCount: 0,
      subsidySum: 0,
      hasList: false,
      hasBank: false,
      source: "unavailable",
      note:
        error instanceof Error
          ? error.message
          : "خواندن پایگاه ارمغان ناموفق بود.",
    };
  }
}

export function formatArmaghanCaseAnswer(
  c: ArmaghanCaseSummary,
  locale: "fa" | "en",
): string {
  if (c.source === "unavailable" || !c.id) {
    return locale === "en"
      ? `I could not load a live Armaghan case.${c.note ? ` (${c.note})` : ""} Configure ARMAGHAN_SQL_USER / ARMAGHAN_SQL_PASSWORD_B64 for read-only access to 10.1.0.155.`
      : `نتوانستم یک پرونده واقعی ارمغان را بخوانم.${c.note ? `\n\nجزئیات: ${c.note}` : ""}\n\nبرای دسترسی فقط‌خواندنی به سرور ۱۰.۱.۰.۱۵۵، متغیرهای ARMAGHAN_SQL_USER و ARMAGHAN_SQL_PASSWORD_B64 را تنظیم کنید.`;
  }

  if (locale === "en") {
    return [
      `Here is a real Armaghan case (read-only):`,
      ``,
      `• Transaction ID: ${c.id}`,
      `• Title: ${c.title}`,
      c.date ? `• Date: ${c.date}` : null,
      c.description ? `• Description: ${c.description}` : null,
      `• Stage: ${c.stageLabel}`,
      `• Beneficiaries (PayedMakeOvers rows): ${c.payedRows.toLocaleString("en-US")}`,
      `• Supply types: ${c.supplyCount}`,
      `• Subsidy sum: ${c.subsidySum.toLocaleString("en-US")}`,
      `• List prepared (Key2): ${c.hasList ? "yes" : "no"}`,
      `• Bank step (Key3): ${c.hasBank ? "yes" : "no"}`,
      ``,
      `You can ask about this case (status, people count, stage, …).`,
    ]
      .filter(Boolean)
      .join("\n");
  }

  return [
    `یک پرونده واقعی از ارمغان (فقط خواندنی):`,
    ``,
    `• شماره تراکنش: ${c.id.toLocaleString("fa-IR")}`,
    `• عنوان: ${c.title}`,
    c.date ? `• تاریخ: ${c.date}` : null,
    c.description ? `• شرح: ${c.description}` : null,
    `• مرحله فعلی: ${c.stageLabel}`,
    `• تعداد ردیف افراد (PayedMakeOvers): ${c.payedRows.toLocaleString("fa-IR")}`,
    `• تعداد محل تأمین: ${c.supplyCount.toLocaleString("fa-IR")}`,
    `• جمع یارانه: ${c.subsidySum.toLocaleString("fa-IR")}`,
    `• لیست افراد (Key2): ${c.hasList ? "ثبت شده" : "ثبت نشده"}`,
    `• مرحله بانک (Key3): ${c.hasBank ? "انجام شده" : "انجام نشده"}`,
    ``,
    `می‌توانید درباره همین پرونده بپرسید (وضعیت، تعداد افراد، مرحله، …).`,
  ]
    .filter(Boolean)
    .join("\n");
}

/** Compact context block for follow-up LLM turns. */
export function armaghanCaseContextBlock(c: ArmaghanCaseSummary): string {
  return [
    "Armaghan case context (read-only SQL 10.1.0.155 / DB_Mostamary):",
    `id=${c.id}`,
    `title=${c.title}`,
    `date=${c.date || ""}`,
    `description=${c.description || ""}`,
    `stage=${c.stageLabel}`,
    `payedRows=${c.payedRows}`,
    `supplyCount=${c.supplyCount}`,
    `subsidySum=${c.subsidySum}`,
    `hasList=${c.hasList}`,
    `hasBank=${c.hasBank}`,
    "Answer only from this case data; do not invent fields. Access is read-only.",
  ].join("\n");
}
