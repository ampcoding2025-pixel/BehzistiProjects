/**
 * Paginated browse of DB_Mostamary.dbo.BankReturn (مستمری برگشتی بانک).
 */
import { getReadPool, getSqlTypes } from "@/lib/db/pool";

export const BANK_RETURN_PAGE_SIZE = 10;

export type BankReturnFilters = {
  q?: string;
  accountNumber?: string;
  bank?: string;
  firstName?: string;
  lastName?: string;
  nid?: string;
  marhale?: string;
  status1?: string;
  moneyMin?: number | null;
  moneyMax?: number | null;
};

export type BankReturnRow = {
  accountNumber: string | null;
  bank: string | null;
  firstName: string | null;
  lastName: string | null;
  nid: string | null;
  marhale: string | null;
  status1: string | null;
  money: number | null;
};

function str(v: unknown): string | null {
  if (v == null) return null;
  const s = String(v).trim();
  return s ? s : null;
}

function num(v: unknown): number | null {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function mapRow(r: Record<string, unknown>): BankReturnRow {
  return {
    accountNumber: str(r.ACCOUNTNUMBER ?? r.AccountNumber),
    bank: str(r.BANK ?? r.Bank),
    firstName: str(r.FIRSTNAME ?? r.FirstName),
    lastName: str(r.LASTNAME ?? r.LastName),
    nid: str(r.NIDSAHEBHESAB ?? r.NidSahebHesab),
    marhale: str(r.MARHALE ?? r.Marhale),
    status1: str(r.Status1 ?? r.STATUS1),
    money: num(r.MONEY ?? r.Money),
  };
}

export function parseBankReturnFilters(
  sp: URLSearchParams,
): BankReturnFilters {
  const moneyMinRaw = sp.get("moneyMin");
  const moneyMaxRaw = sp.get("moneyMax");
  return {
    q: (sp.get("q") || "").trim() || undefined,
    accountNumber: (sp.get("accountNumber") || "").trim() || undefined,
    bank: (sp.get("bank") || "").trim() || undefined,
    firstName: (sp.get("firstName") || "").trim() || undefined,
    lastName: (sp.get("lastName") || "").trim() || undefined,
    nid: (sp.get("nid") || "").trim() || undefined,
    marhale: (sp.get("marhale") || "").trim() || undefined,
    status1: (sp.get("status1") || "").trim() || undefined,
    moneyMin:
      moneyMinRaw != null && moneyMinRaw !== ""
        ? Number(moneyMinRaw)
        : null,
    moneyMax:
      moneyMaxRaw != null && moneyMaxRaw !== ""
        ? Number(moneyMaxRaw)
        : null,
  };
}

type Bound = { where: string };

function bindFilters(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  req: any,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  sql: any,
  f: BankReturnFilters,
): Bound {
  const parts: string[] = ["1=1"];

  if (f.q) {
    req.input("q", sql.NVarChar, `%${f.q}%`);
    parts.push(`(
      CAST(ACCOUNTNUMBER AS nvarchar(100)) LIKE @q
      OR CAST(BANK AS nvarchar(100)) LIKE @q
      OR CAST(FIRSTNAME AS nvarchar(100)) LIKE @q
      OR CAST(LASTNAME AS nvarchar(100)) LIKE @q
      OR CAST(NIDSAHEBHESAB AS nvarchar(50)) LIKE @q
      OR CAST(MARHALE AS nvarchar(50)) LIKE @q
      OR CAST(Status1 AS nvarchar(100)) LIKE @q
    )`);
  }
  if (f.accountNumber) {
    req.input("accountNumber", sql.NVarChar, `%${f.accountNumber}%`);
    parts.push(`CAST(ACCOUNTNUMBER AS nvarchar(100)) LIKE @accountNumber`);
  }
  if (f.bank) {
    req.input("bank", sql.NVarChar, f.bank);
    parts.push(`CAST(BANK AS nvarchar(100)) = @bank`);
  }
  if (f.firstName) {
    req.input("firstName", sql.NVarChar, `%${f.firstName}%`);
    parts.push(`CAST(FIRSTNAME AS nvarchar(100)) LIKE @firstName`);
  }
  if (f.lastName) {
    req.input("lastName", sql.NVarChar, `%${f.lastName}%`);
    parts.push(`CAST(LASTNAME AS nvarchar(100)) LIKE @lastName`);
  }
  if (f.nid) {
    req.input("nid", sql.NVarChar, `%${f.nid}%`);
    parts.push(`CAST(NIDSAHEBHESAB AS nvarchar(50)) LIKE @nid`);
  }
  if (f.marhale) {
    req.input("marhale", sql.NVarChar, f.marhale);
    parts.push(`CAST(MARHALE AS nvarchar(50)) = @marhale`);
  }
  if (f.status1) {
    req.input("status1", sql.NVarChar, f.status1);
    parts.push(`CAST(Status1 AS nvarchar(100)) = @status1`);
  }
  if (f.moneyMin != null && Number.isFinite(f.moneyMin)) {
    req.input("moneyMin", sql.Float, f.moneyMin);
    parts.push(`TRY_CONVERT(float, MONEY) >= @moneyMin`);
  }
  if (f.moneyMax != null && Number.isFinite(f.moneyMax)) {
    req.input("moneyMax", sql.Float, f.moneyMax);
    parts.push(`TRY_CONVERT(float, MONEY) <= @moneyMax`);
  }

  return { where: parts.join(" AND ") };
}

export async function listBankReturnMeta() {
  const pool = await getReadPool();

  const [banks, statuses, marhales] = await Promise.all([
    pool.request().query(`
      SELECT TOP 80 CAST(BANK AS nvarchar(100)) AS v, COUNT_BIG(1) AS c
      FROM dbo.BankReturn WITH (NOLOCK)
      WHERE BANK IS NOT NULL AND LTRIM(RTRIM(CAST(BANK AS nvarchar(100)))) <> N''
      GROUP BY CAST(BANK AS nvarchar(100))
      ORDER BY c DESC
    `),
    pool.request().query(`
      SELECT TOP 80 CAST(Status1 AS nvarchar(100)) AS v, COUNT_BIG(1) AS c
      FROM dbo.BankReturn WITH (NOLOCK)
      WHERE Status1 IS NOT NULL AND LTRIM(RTRIM(CAST(Status1 AS nvarchar(100)))) <> N''
      GROUP BY CAST(Status1 AS nvarchar(100))
      ORDER BY c DESC
    `),
    pool.request().query(`
      SELECT TOP 60 CAST(MARHALE AS nvarchar(50)) AS v, COUNT_BIG(1) AS c
      FROM dbo.BankReturn WITH (NOLOCK)
      WHERE MARHALE IS NOT NULL AND LTRIM(RTRIM(CAST(MARHALE AS nvarchar(50)))) <> N''
      GROUP BY CAST(MARHALE AS nvarchar(50))
      ORDER BY v DESC
    `),
  ]);

  return {
    banks: (banks.recordset as { v?: string; c?: number }[]).map((r) => ({
      value: String(r.v || ""),
      count: Number(r.c || 0),
    })),
    statuses: (statuses.recordset as { v?: string; c?: number }[]).map((r) => ({
      value: String(r.v || ""),
      count: Number(r.c || 0),
    })),
    marhales: (marhales.recordset as { v?: string; c?: number }[]).map((r) => ({
      value: String(r.v || ""),
      count: Number(r.c || 0),
    })),
  };
}

export async function browseBankReturn(opts: {
  page?: number;
  pageSize?: number;
  filters?: BankReturnFilters;
}) {
  const pageSize = Math.min(
    100,
    Math.max(1, opts.pageSize || BANK_RETURN_PAGE_SIZE),
  );
  const page = Math.max(1, opts.page || 1);
  const offset = (page - 1) * pageSize;
  const filters = opts.filters || {};

  const pool = await getReadPool();
  const sql = await getSqlTypes();

  const countReq = pool.request();
  const pageReq = pool.request();
  const bound = bindFilters(countReq, sql, filters);
  bindFilters(pageReq, sql, filters);

  pageReq.input("offset", sql.Int, offset);
  pageReq.input("pageSize", sql.Int, pageSize);

  const fromSql = `
    FROM dbo.BankReturn WITH (NOLOCK)
    WHERE ${bound.where}
  `;

  const [countRs, rs] = await Promise.all([
    countReq.query(`SELECT COUNT_BIG(1) AS Total ${fromSql}`),
    pageReq.query(`
      SELECT
        ACCOUNTNUMBER,
        BANK,
        FIRSTNAME,
        LASTNAME,
        NIDSAHEBHESAB,
        MARHALE,
        Status1,
        MONEY
      ${fromSql}
      ORDER BY
        TRY_CONVERT(bigint, MARHALE) DESC,
        CAST(NIDSAHEBHESAB AS nvarchar(50)),
        CAST(ACCOUNTNUMBER AS nvarchar(100))
      OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY
    `),
  ]);

  const total = Number(
    (countRs.recordset[0] as { Total?: number } | undefined)?.Total || 0,
  );
  const totalPages = Math.max(1, Math.ceil(total / pageSize) || 1);
  const rows = (rs.recordset as Record<string, unknown>[]).map(mapRow);

  return {
    ok: true as const,
    rows,
    page,
    pageSize,
    total,
    totalPages,
    filters,
  };
}

const DRAFT_MAX_ROWS = 200_000;

function csvEscape(v: string | number | null | undefined): string {
  if (v == null) return "";
  const s = String(v);
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

/** Full filtered BankReturn export (پیش‌نویس) as UTF-8 CSV with BOM. */
export async function downloadBankReturnDraft(opts: {
  filters?: BankReturnFilters;
  maxRows?: number;
}) {
  const filters = opts.filters || {};
  const maxRows = Math.min(
    DRAFT_MAX_ROWS,
    Math.max(1, opts.maxRows || DRAFT_MAX_ROWS),
  );

  const pool = await getReadPool();
  const sql = await getSqlTypes();
  const req = pool.request();
  req.timeout = 180_000;
  const bound = bindFilters(req, sql, filters);
  req.input("maxRows", sql.Int, maxRows);

  const rs = await req.query(`
    SELECT TOP (@maxRows)
      ACCOUNTNUMBER,
      BANK,
      FIRSTNAME,
      LASTNAME,
      NIDSAHEBHESAB,
      MARHALE,
      Status1,
      MONEY
    FROM dbo.BankReturn WITH (NOLOCK)
    WHERE ${bound.where}
    ORDER BY
      TRY_CONVERT(bigint, MARHALE) DESC,
      CAST(NIDSAHEBHESAB AS nvarchar(50)),
      CAST(ACCOUNTNUMBER AS nvarchar(100))
  `);

  const rows = (rs.recordset as Record<string, unknown>[]).map(mapRow);
  const header = [
    "ACCOUNTNUMBER",
    "BANK",
    "FIRSTNAME",
    "LASTNAME",
    "NIDSAHEBHESAB",
    "MARHALE",
    "Status1",
    "MONEY",
  ].join(",");
  const lines = rows.map((r) =>
    [
      csvEscape(r.accountNumber),
      csvEscape(r.bank),
      csvEscape(r.firstName),
      csvEscape(r.lastName),
      csvEscape(r.nid),
      csvEscape(r.marhale),
      csvEscape(r.status1),
      csvEscape(r.money),
    ].join(","),
  );
  const stamp = new Date()
    .toISOString()
    .slice(0, 19)
    .replace(/[:T]/g, "-");
  const filename = `bank-return-draft-${stamp}.csv`;
  const body = `\uFEFF${header}\r\n${lines.join("\r\n")}\r\n`;

  return { body, filename, rowCount: rows.length };
}
