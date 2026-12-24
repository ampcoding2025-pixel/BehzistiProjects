/**
 * Yarane create window: last transaction written to PayedMakeOvers,
 * then a next-start date (default +28 days) that admin can change.
 */
import { ensureAppSchema, getAppPool, getAppSql } from "@/lib/db/app-db";
import { ensureActiveTarget, getDbTarget, getReadPool, sql } from "@/lib/db/pool";
import {
  bestPersonName,
  resolveDbUserDisplayNames,
} from "@/lib/auth/db-users";
import {
  JALALI_MONTHS_FA,
  gregorianToJalali,
  isoToShamsi,
  jalaliMonthLength,
  shamsiToIso,
} from "@/lib/shamsi";
import {
  YARANE_DOC_TYPES,
  YARANE_EXTRA_TYPES,
  getYaraneDocType,
} from "@/lib/wizard/yarane-types";

export const YARANE_CYCLE_DAYS = 28;

export type YaraneScheduleRow = {
  supplyLocationId: number;
  shortFa: string;
  titleFa: string;
  lastTrId: number | null;
  lastDate: string | null;
  lastTitle: string | null;
  suggestedNextStart: string | null;
  nextStartDate: string | null;
  overridden: boolean;
  canCreateToday: boolean;
};

function isoDate(value: unknown): string | null {
  if (value == null || value === "") return null;
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const y = value.getUTCFullYear();
    const m = String(value.getUTCMonth() + 1).padStart(2, "0");
    const d = String(value.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  const m = String(value).match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1]! : null;
}

export function addDaysIso(isoYmd: string, days: number): string {
  const [y, m, d] = isoYmd.split("-").map((n) => Number(n));
  const dt = new Date(Date.UTC(y!, (m || 1) - 1, (d || 1) + days));
  return dt.toISOString().slice(0, 10);
}

function shamsiLabel(iso: string | null): string {
  if (!iso) return "—";
  const s = isoToShamsi(iso);
  if (!s) return iso;
  return `${s.jy}/${String(s.jm).padStart(2, "0")}/${String(s.jd).padStart(2, "0")}`;
}

function todayIso(): string {
  const n = new Date();
  const y = n.getFullYear();
  const m = String(n.getMonth() + 1).padStart(2, "0");
  const d = String(n.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

async function ensureScheduleTable() {
  await ensureAppSchema();
  const pool = await getAppPool();
  await pool.request().query(`
    IF OBJECT_ID(N'dbo.YaraneNextStart', N'U') IS NULL
    BEGIN
      CREATE TABLE dbo.YaraneNextStart (
        SupplyLocationId int NOT NULL CONSTRAINT PK_YaraneNextStart PRIMARY KEY,
        NextStartDate date NOT NULL,
        LastTransactionId bigint NULL,
        UpdatedBy nvarchar(100) NULL,
        UpdatedAt datetime2 NOT NULL CONSTRAINT DF_YaraneNextStart_At DEFAULT (SYSUTCDATETIME())
      );
    END
  `);
}

type LastMain = {
  supplyLocationId: number;
  trId: number;
  date: string;
  title: string;
};

let lastMainCache: {
  at: number;
  target: string;
  map: Map<number, LastMain>;
} | null = null;

async function loadLastMainBySupply(): Promise<Map<number, LastMain>> {
  await ensureActiveTarget();
  const target = getDbTarget();
  if (
    lastMainCache &&
    lastMainCache.target === target &&
    Date.now() - lastMainCache.at < 60_000
  ) {
    return lastMainCache.map;
  }
  const pool = await getReadPool();
  const req = pool.request();
  req.timeout = 120_000;
  const rs = await req.query(`
    ;WITH lastDate AS (
      SELECT
        p.MakeOverSupplyLocationId AS SupplyId,
        MAX(t.[Date]) AS MaxDate
      FROM dbo.PayedMakeOvers AS p WITH (NOLOCK)
      INNER JOIN dbo.MakeOverTransactions AS t WITH (NOLOCK)
        ON t.Id = p.TransactionId
      WHERE p.MakeOverSupplyLocationId IS NOT NULL
      GROUP BY p.MakeOverSupplyLocationId
    ),
    lastTxn AS (
      SELECT
        ld.SupplyId,
        MAX(t.Id) AS TrId
      FROM lastDate AS ld
      INNER JOIN dbo.MakeOverTransactions AS t WITH (NOLOCK)
        ON t.[Date] = ld.MaxDate
      INNER JOIN dbo.PayedMakeOvers AS p WITH (NOLOCK)
        ON p.TransactionId = t.Id
       AND p.MakeOverSupplyLocationId = ld.SupplyId
      GROUP BY ld.SupplyId
    )
    SELECT
      lt.SupplyId,
      lt.TrId,
      CONVERT(char(10), t.[Date], 23) AS TxnDate,
      t.Title
    FROM lastTxn AS lt
    INNER JOIN dbo.MakeOverTransactions AS t WITH (NOLOCK)
      ON t.Id = lt.TrId
  `);
  const map = new Map<number, LastMain>();
  for (const row of rs.recordset as Array<Record<string, unknown>>) {
    const supplyLocationId = Number(row.SupplyId);
    const trId = Number(row.TrId);
    const date = isoDate(row.TxnDate);
    if (!supplyLocationId || !trId || !date) continue;
    map.set(supplyLocationId, {
      supplyLocationId,
      trId,
      date,
      title: String(row.Title || ""),
    });
  }
  lastMainCache = { at: Date.now(), target, map };
  return map;
}

type Override = {
  nextStartDate: string;
  lastTransactionId: number | null;
};

async function loadOverrides(): Promise<Map<number, Override>> {
  const map = new Map<number, Override>();
  try {
    await ensureScheduleTable();
    const pool = await getAppPool();
    const rs = await pool.request().query(`
      SELECT SupplyLocationId, CONVERT(char(10), NextStartDate, 23) AS NextStartDate, LastTransactionId
      FROM dbo.YaraneNextStart WITH (NOLOCK)
    `);
    for (const row of rs.recordset as Array<Record<string, unknown>>) {
      const id = Number(row.SupplyLocationId);
      const next = isoDate(row.NextStartDate);
      if (!id || !next) continue;
      map.set(id, {
        nextStartDate: next,
        lastTransactionId:
          row.LastTransactionId == null ? null : Number(row.LastTransactionId),
      });
    }
  } catch (err) {
    console.error("[yarane-schedule] overrides", err);
  }
  return map;
}

function catalog() {
  const seen = new Set<number>();
  const rows = [];
  for (const t of [...YARANE_DOC_TYPES, ...YARANE_EXTRA_TYPES]) {
    if (seen.has(t.supplyLocationId)) continue;
    seen.add(t.supplyLocationId);
    rows.push(t);
  }
  return rows;
}

export async function listYaraneSchedule(): Promise<YaraneScheduleRow[]> {
  const [last, overrides] = await Promise.all([
    loadLastMainBySupply(),
    loadOverrides(),
  ]);
  const today = todayIso();
  return catalog().map((t) => {
    const prev = last.get(t.supplyLocationId) || null;
    const suggested = prev ? addDaysIso(prev.date, YARANE_CYCLE_DAYS) : null;
    const saved = overrides.get(t.supplyLocationId);
    const overrideApplies =
      !!saved &&
      !!prev &&
      (saved.lastTransactionId == null || saved.lastTransactionId === prev.trId);
    const nextStartDate = overrideApplies ? saved!.nextStartDate : suggested;
    return {
      supplyLocationId: t.supplyLocationId,
      shortFa: t.shortFa,
      titleFa: t.titleFa,
      lastTrId: prev?.trId ?? null,
      lastDate: prev?.date ?? null,
      lastTitle: prev?.title ?? null,
      suggestedNextStart: suggested,
      nextStartDate,
      overridden: overrideApplies,
      canCreateToday: !nextStartDate || today >= nextStartDate,
    };
  });
}

export async function saveYaraneNextStart(opts: {
  supplyLocationId: number;
  nextStartDate: string;
  actor?: string;
}): Promise<YaraneScheduleRow> {
  const supplyLocationId = Math.floor(Number(opts.supplyLocationId));
  if (!getYaraneDocType(supplyLocationId)) {
    throw new Error("محل تأمین نامعتبر است");
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(opts.nextStartDate)) {
    throw new Error("تاریخ شروع بعدی نامعتبر است");
  }
  const rows = await listYaraneSchedule();
  const current = rows.find((r) => r.supplyLocationId === supplyLocationId);
  if (!current?.lastTrId) {
    throw new Error("برای این محل تأمین هنوز تراکنشی در جدول اصلی ثبت نشده است");
  }
  await ensureScheduleTable();
  const pool = await getAppPool();
  const sqlApp = await getAppSql();
  const req = pool.request();
  req.input("id", sqlApp.Int, supplyLocationId);
  req.input("next", sqlApp.NVarChar, opts.nextStartDate);
  req.input("trId", sqlApp.BigInt, current.lastTrId);
  req.input("actor", sqlApp.NVarChar, (opts.actor || "").slice(0, 100) || null);
  await req.query(`
    MERGE dbo.YaraneNextStart AS t
    USING (SELECT @id AS SupplyLocationId) AS s
      ON t.SupplyLocationId = s.SupplyLocationId
    WHEN MATCHED THEN UPDATE SET
      NextStartDate = CAST(@next AS date),
      LastTransactionId = @trId,
      UpdatedBy = @actor,
      UpdatedAt = SYSUTCDATETIME()
    WHEN NOT MATCHED THEN INSERT (
      SupplyLocationId, NextStartDate, LastTransactionId, UpdatedBy
    ) VALUES (
      @id, CAST(@next AS date), @trId, @actor
    );
  `);
  const next = await listYaraneSchedule();
  const saved = next.find((r) => r.supplyLocationId === supplyLocationId);
  if (!saved) throw new Error("ذخیره تاریخ شروع بعدی ناموفق بود");
  return saved;
}

export async function assertYaraneCreateAllowed(supplyIds: number[]): Promise<void> {
  const wanted = [...new Set(supplyIds.filter((n) => Number.isFinite(n) && n > 0))];
  if (!wanted.length) return;
  const rows = await listYaraneSchedule();
  const blocked = rows.filter(
    (r) => wanted.includes(r.supplyLocationId) && !r.canCreateToday && r.nextStartDate,
  );
  if (!blocked.length) return;
  const detail = blocked
    .map(
      (r) =>
        `#${r.supplyLocationId} از ${shamsiLabel(r.nextStartDate)} (آخرین تراکنش #${r.lastTrId})`,
    )
    .join("؛ ");
  throw new Error(`ایجاد تراکنش این محل تأمین هنوز مجاز نیست: ${detail}`);
}

export type YaraneMonthTxnRow = {
  trId: number;
  title: string;
  date: string | null;
  dateShamsi: string;
  registrar: string;
  creator: string;
  status: "draft" | "approved";
  statusFa: string;
  family: "yarane" | "mostamari";
  familyFa: string;
};

export type YaraneMonthTxnPage = {
  jy: number;
  jm: number;
  monthLabel: string;
  from: string;
  to: string;
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  rows: YaraneMonthTxnRow[];
};

function currentJalaliMonth(now = new Date()) {
  const j = gregorianToJalali(now.getFullYear(), now.getMonth() + 1, now.getDate());
  const from = shamsiToIso(j.jy, j.jm, 1);
  const lastDay = jalaliMonthLength(j.jy, j.jm);
  const toExclusive =
    j.jm === 12
      ? shamsiToIso(j.jy + 1, 1, 1)
      : shamsiToIso(j.jy, j.jm + 1, 1);
  return {
    jy: j.jy,
    jm: j.jm,
    from,
    to: shamsiToIso(j.jy, j.jm, lastDay),
    toExclusive,
    monthLabel: `${JALALI_MONTHS_FA[j.jm - 1]} ${j.jy}`,
  };
}

type MonthHeader = {
  trId: number;
  title: string;
  date: string | null;
  registrar: string;
  approved: boolean;
  family: "yarane" | "mostamari";
};

function isoDay(value: string | undefined) {
  const text = String(value || "").trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : "";
}

/** Yarane + mostamari headers in an inclusive ISO date range. Defaults to the current Persian month. */
export async function listCurrentMonthYaraneTxns(range?: {
  from?: string;
  to?: string;
}): Promise<YaraneMonthTxnPage> {
  const month = currentJalaliMonth();
  const from = isoDay(range?.from) || month.from;
  const to = isoDay(range?.to) || month.to;
  if (from > to) throw new Error("تاریخ شروع باید قبل از تاریخ پایان باشد");
  const toExclusive = addDaysIso(to, 1);
  await ensureActiveTarget();
  const pool = await getReadPool();

  const yaraneReq = pool.request();
  yaraneReq.timeout = 30_000;
  yaraneReq.input("from", sql.NVarChar(10), from);
  yaraneReq.input("to", sql.NVarChar(10), toExclusive);
  const mostReq = pool.request();
  mostReq.timeout = 30_000;
  mostReq.input("from", sql.NVarChar(10), from);
  mostReq.input("to", sql.NVarChar(10), toExclusive);

  const [yaraneRs, mostRs] = await Promise.all([
    yaraneReq.query(`
      SELECT
        t.Id,
        t.Title,
        CONVERT(char(10), t.[Date], 23) AS TxnDate,
        t.Registrar,
        t.Key2,
        CASE WHEN EXISTS (
          SELECT 1 FROM dbo.PayedMakeOvers px WITH (NOLOCK)
          WHERE px.TransactionId = t.Id
        ) THEN 1 ELSE 0 END AS writtenToMain
      FROM dbo.MakeOverTransactions AS t WITH (NOLOCK)
      WHERE t.[Date] >= CAST(@from AS date)
        AND t.[Date] < CAST(@to AS date)
    `),
    mostReq.query(`
      SELECT
        t.Id,
        t.Title,
        CONVERT(char(10), t.RegistrationDate, 23) AS TxnDate,
        ru.UserID AS Registrar,
        t.AcceptorUserId,
        t.AcceptanceDateTime,
        t.Ky,
        CASE WHEN EXISTS (
          SELECT 1 FROM dbo.PayedContinusPayment px WITH (NOLOCK)
          WHERE px.TransactionId = t.Id
        ) THEN 1 ELSE 0 END AS writtenToMain
      FROM dbo.PayedTransaction AS t WITH (NOLOCK)
      LEFT JOIN dbo.[User] AS ru WITH (NOLOCK) ON ru.ID = t.UserRegistrarId
      WHERE t.RegistrationDate >= CAST(@from AS date)
        AND t.RegistrationDate < CAST(@to AS date)
    `),
  ]);

  const headers: MonthHeader[] = [];
  for (const r of yaraneRs.recordset as Array<Record<string, unknown>>) {
    headers.push({
      trId: Number(r.Id),
      title: String(r.Title || ""),
      date: isoDate(r.TxnDate),
      registrar: String(r.Registrar || "").trim(),
      approved: !!String(r.Key2 || "").trim() || Number(r.writtenToMain) === 1,
      family: "yarane",
    });
  }
  for (const r of mostRs.recordset as Array<Record<string, unknown>>) {
    headers.push({
      trId: Number(r.Id),
      title: String(r.Title || ""),
      date: isoDate(r.TxnDate),
      registrar: String(r.Registrar || "").trim(),
      approved:
        r.AcceptorUserId != null ||
        r.AcceptanceDateTime != null ||
        (String(r.Ky || "").trim() !== "" && String(r.Ky || "").trim() !== "CANCELLED") ||
        (Number(r.writtenToMain) === 1 && String(r.Ky || "").trim() !== "CANCELLED"),
      family: "mostamari",
    });
  }
  headers.sort((a, b) => {
    if (a.family !== b.family) return a.family === "yarane" ? -1 : 1;
    return b.trId - a.trId;
  });

  const registrars = [...new Set(headers.map((h) => h.registrar).filter(Boolean))];
  let names: Record<string, string> = {};
  try {
    names = await resolveDbUserDisplayNames(registrars);
  } catch {
    names = {};
  }

  const rows: YaraneMonthTxnRow[] = headers.map((h) => {
    const person = bestPersonName(h.registrar, names[h.registrar.toLowerCase()]);
    return {
      trId: h.trId,
      title: h.title,
      date: h.date,
      dateShamsi: shamsiLabel(h.date),
      registrar: h.registrar,
      creator: person || h.registrar || "—",
      status: h.approved ? "approved" : "draft",
      statusFa: h.approved ? "تاییدشده" : "پیش‌نویس",
      family: h.family,
      familyFa: h.family === "mostamari" ? "مستمری" : "یارانه",
    };
  });

  const fromShamsi = isoToShamsi(from);
  const toShamsi = isoToShamsi(to);
  const sameMonth =
    from === month.from && to === month.to && fromShamsi && toShamsi;
  const periodLabel = sameMonth
    ? month.monthLabel
    : fromShamsi && toShamsi
      ? `${fromShamsi.jy}/${String(fromShamsi.jm).padStart(2, "0")}/${String(fromShamsi.jd).padStart(2, "0")} تا ${toShamsi.jy}/${String(toShamsi.jm).padStart(2, "0")}/${String(toShamsi.jd).padStart(2, "0")}`
      : `${from} تا ${to}`;

  return {
    jy: month.jy,
    jm: month.jm,
    monthLabel: periodLabel,
    from,
    to,
    page: 1,
    pageSize: rows.length || 10,
    total: rows.length,
    totalPages: 1,
    rows,
  };
}

export async function yaraneTransactionWrittenToMain(trId: number): Promise<boolean> {
  if (!Number.isFinite(trId) || trId <= 0) return false;
  await ensureActiveTarget();
  const pool = await getReadPool();
  const rs = await pool
    .request()
    .input("id", sql.Int, trId)
    .query(`
      SELECT CASE WHEN EXISTS (
        SELECT 1 FROM dbo.PayedMakeOvers WITH (NOLOCK) WHERE TransactionId = @id
      ) THEN 1 ELSE 0 END AS written
    `);
  return Number(rs.recordset[0]?.written) === 1;
}
