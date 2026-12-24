/**
 * Hold / «برگشتی قبل از پرداخت» — flag on the calc row itself (155).
 * IsNotPaid = 1 → will not be paid; 0 → will be paid.
 * No separate MostamariPayHold table.
 */
import {
  ensureMostamariNotPaidColumns,
  IS_NOT_PAID_COL,
  NOT_PAID_REASON_COL,
  NOT_PAID_REVIEWED_COL,
  mostamariNotPaidColumnsPresent,
  sqlIsNotPaid,
} from "@/lib/lab/pay-not-paid";
import { resolveMostamariPayTable } from "@/lib/lab/calc-draft";
import { getReadPool, getWritePool, sql } from "@/lib/db/pool";
import { targetAllowsWrites } from "@/lib/db/config";

export type MostamariHoldStatus = "pending" | "assessed" | "released";

export type MostamariPayHoldRow = {
  id: string;
  transactionId: number;
  personId: number;
  accountNumber: string;
  supplyLocationId: number | null;
  nid: string | null;
  firstName: string | null;
  lastName: string | null;
  money: number | null;
  reason: string | null;
  status: MostamariHoldStatus;
  heldAt: string;
  heldBy: string | null;
  notes: string | null;
};

export type MostamariPayHoldKey = {
  personId: number;
  accountNumber: string;
};

export type MostamariHoldPayScope = "all" | "pay" | "hold";

type Backend = "pay-table";

function holdKey(personId: number, accountNumber: string) {
  return `${personId}|${String(accountNumber || "").trim()}`;
}

function normalizeAcc(acc: unknown) {
  return String(acc ?? "").trim();
}

function statusFromFlags(isNotPaid: number, reviewed: number): MostamariHoldStatus {
  if (!isNotPaid) return "released";
  return reviewed ? "assessed" : "pending";
}

async function payTablesForTr(trId: number): Promise<string[]> {
  const primary = await resolveMostamariPayTable(trId);
  const tables = [primary];
  const other =
    primary === "dbo.PayedContinusPayment"
      ? "dbo.PayedContinusPayment_Draft"
      : "dbo.PayedContinusPayment";
  if (!tables.includes(other)) tables.push(other);
  return tables;
}

/** Prefer 155 pay-table flags; always this backend. Read paths: no ALTER. */
export async function ensureMostamariPayHoldStore(): Promise<Backend> {
  // Presence check only — DDL is reserved for explicit hold writes.
  await mostamariNotPaidColumnsPresent();
  return "pay-table";
}

export function mostamariPayHoldBackend(): Backend | null {
  return "pay-table";
}

export async function listMostamariPayHolds(opts: {
  trId?: number;
  status?: MostamariHoldStatus | "all";
  page?: number;
  pageSize?: number;
  q?: string;
}): Promise<{
  backend: Backend;
  rows: MostamariPayHoldRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}> {
  const page = Math.max(1, Math.floor(opts.page || 1));
  const pageSize = Math.min(200, Math.max(1, Math.floor(opts.pageSize || 10)));
  const status = opts.status || "pending";
  const q = (opts.q || "").trim();

  if (!(await mostamariNotPaidColumnsPresent())) {
    return {
      backend: "pay-table" as const,
      rows: [],
      total: 0,
      page,
      pageSize,
      totalPages: 1,
    };
  }

  const pool = await getReadPool();
  const payTable =
    opts.trId && opts.trId > 0
      ? await resolveMostamariPayTable(opts.trId)
      : "dbo.PayedContinusPayment";

  const whereParts: string[] = [sqlIsNotPaid("p")];
  if (opts.trId && opts.trId > 0) whereParts.push("p.TransactionId = @trId");
  if (status === "pending") {
    whereParts.push(`ISNULL(p.${NOT_PAID_REVIEWED_COL}, 0) = 0`);
  } else if (status === "assessed") {
    whereParts.push(`ISNULL(p.${NOT_PAID_REVIEWED_COL}, 0) = 1`);
  } else if (status === "released") {
    // released rows are IsNotPaid=0 — not in this list by design
    whereParts.push("1=0");
  }
  if (q) {
    whereParts.push(
      `(LTRIM(RTRIM(per.NID)) LIKE @q OR per.FirstName LIKE @q OR per.LastName LIKE @q OR CAST(p.PersonId AS nvarchar(30)) LIKE @q)`,
    );
  }
  const whereSql = `WHERE ${whereParts.join(" AND ")}`;

  const bind = (req: {
    input: (n: string, t: unknown, v: unknown) => unknown;
  }) => {
    if (opts.trId && opts.trId > 0) req.input("trId", sql.Int, opts.trId);
    if (q) req.input("q", sql.NVarChar, `%${q}%`);
  };

  const countReq = pool.request();
  countReq.timeout = 90_000;
  bind(countReq);
  const countRs = await countReq.query(`
    SELECT COUNT_BIG(*) AS total
    FROM ${payTable} AS p WITH (NOLOCK)
    LEFT JOIN dbo.Person AS per WITH (NOLOCK) ON per.ID = p.PersonId
    ${whereSql}
  `);
  const total = Number(countRs.recordset[0]?.total || 0);

  const dataReq = pool.request();
  dataReq.timeout = 90_000;
  dataReq.input("offset", sql.Int, (page - 1) * pageSize);
  dataReq.input("fetchN", sql.Int, pageSize);
  bind(dataReq);
  const data = await dataReq.query(`
    SELECT
      p.Id AS PayId,
      p.TransactionId,
      p.PersonId,
      LTRIM(RTRIM(p.AccountNumber)) AS AccountNumber,
      p.SupplyLocationId,
      LTRIM(RTRIM(per.NID)) AS NID,
      LTRIM(RTRIM(per.FirstName)) AS FirstName,
      LTRIM(RTRIM(per.LastName)) AS LastName,
      p.Money,
      p.${NOT_PAID_REASON_COL} AS Reason,
      p.${IS_NOT_PAID_COL} AS IsNotPaid,
      p.${NOT_PAID_REVIEWED_COL} AS Reviewed
    FROM ${payTable} AS p WITH (NOLOCK)
    LEFT JOIN dbo.Person AS per WITH (NOLOCK) ON per.ID = p.PersonId
    ${whereSql}
    ORDER BY p.Id DESC
    OFFSET @offset ROWS FETCH NEXT @fetchN ROWS ONLY
  `);

  const rows: MostamariPayHoldRow[] = (
    data.recordset as Record<string, unknown>[]
  ).map((r) => {
    const reviewed = Number(r.Reviewed) === 1;
    const isNotPaid = Number(r.IsNotPaid) === 1;
    return {
      id: String(r.PayId),
      transactionId: Number(r.TransactionId),
      personId: Number(r.PersonId),
      accountNumber: normalizeAcc(r.AccountNumber),
      supplyLocationId:
        r.SupplyLocationId == null ? null : Number(r.SupplyLocationId),
      nid: r.NID == null ? null : String(r.NID),
      firstName: r.FirstName == null ? null : String(r.FirstName),
      lastName: r.LastName == null ? null : String(r.LastName),
      money: r.Money == null ? null : Number(r.Money),
      reason: r.Reason == null ? null : String(r.Reason),
      status: statusFromFlags(isNotPaid ? 1 : 0, reviewed ? 1 : 0),
      heldAt: new Date().toISOString(),
      heldBy: null,
      notes: null,
    };
  });

  return {
    backend: "pay-table",
    rows,
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize) || 1),
  };
}

export async function getActiveMostamariHoldKeySet(
  trId: number,
): Promise<Set<string>> {
  const set = new Set<string>();
  // Never ALTER here — list load must stay read-only (155 MStran DDL trigger).
  if (!(await mostamariNotPaidColumnsPresent())) return set;
  const pool = await getReadPool();
  const payTable = await resolveMostamariPayTable(trId);
  const req = pool.request();
  req.timeout = 60_000;
  req.input("trId", sql.Int, trId);
  const rs = await req.query(`
    SELECT DISTINCT p.PersonId, LTRIM(RTRIM(p.AccountNumber)) AS AccountNumber
    FROM ${payTable} AS p WITH (NOLOCK)
    WHERE p.TransactionId = @trId AND ${sqlIsNotPaid("p")}
  `);
  for (const r of rs.recordset as Array<{
    PersonId: unknown;
    AccountNumber: unknown;
  }>) {
    set.add(holdKey(Number(r.PersonId), normalizeAcc(r.AccountNumber)));
  }
  return set;
}

export async function countActiveMostamariHolds(trId: number): Promise<number> {
  // Never ALTER here — same as getActiveMostamariHoldKeySet.
  if (!(await mostamariNotPaidColumnsPresent())) return 0;
  const pool = await getReadPool();
  const payTable = await resolveMostamariPayTable(trId);
  const req = pool.request();
  req.timeout = 60_000;
  req.input("trId", sql.Int, trId);
  const rs = await req.query(`
    SELECT COUNT_BIG(DISTINCT CONCAT(p.PersonId, N'|', LTRIM(RTRIM(p.AccountNumber)))) AS cnt
    FROM ${payTable} AS p WITH (NOLOCK)
    WHERE p.TransactionId = @trId AND ${sqlIsNotPaid("p")}
  `);
  return Number(rs.recordset[0]?.cnt || 0);
}

export async function addMostamariPayHolds(opts: {
  trId: number;
  rows: Array<{
    personId: number;
    accountNumber?: string | null;
    supplyLocationId?: number | null;
    nid?: string | null;
    firstName?: string | null;
    lastName?: string | null;
    money?: number | null;
  }>;
  reason?: string | null;
  heldBy?: string | null;
  notes?: string | null;
}): Promise<{ added: number; skipped: number; backend: Backend }> {
  if (!targetAllowsWrites()) {
    throw new Error(
      "ثبت برگشتی نیاز به هدف نوشتنی دارد — تولید (155) با PAYDISK_HQ_WRITES",
    );
  }
  await ensureMostamariNotPaidColumns();
  const reason = (opts.reason || "عدم پرداخت — بررسی بعدی").slice(0, 400);
  const incoming = opts.rows
    .map((r) => ({
      personId: Number(r.personId),
      accountNumber: normalizeAcc(r.accountNumber),
    }))
    .filter((r) => Number.isFinite(r.personId) && r.personId > 0);

  if (!incoming.length) {
    return { added: 0, skipped: 0, backend: "pay-table" };
  }

  const pool = await getWritePool();
  const tables = await payTablesForTr(opts.trId);
  let added = 0;
  let skipped = 0;

  for (const r of incoming) {
    let touched = 0;
    for (const table of tables) {
      const req = pool.request();
      req.timeout = 60_000;
      req.input("trId", sql.Int, opts.trId);
      req.input("personId", sql.BigInt, r.personId);
      req.input("acc", sql.NVarChar, r.accountNumber);
      req.input("reason", sql.NVarChar, reason);
      try {
        const rs = await req.query(`
          UPDATE ${table}
          SET ${IS_NOT_PAID_COL} = 1,
              ${NOT_PAID_REASON_COL} = @reason,
              ${NOT_PAID_REVIEWED_COL} = 0
          WHERE TransactionId = @trId
            AND PersonId = @personId
            AND LTRIM(RTRIM(AccountNumber)) = @acc
            AND ISNULL(${IS_NOT_PAID_COL}, 0) = 0;
          SELECT @@ROWCOUNT AS n;
        `);
        touched += Number(rs.recordset[0]?.n || 0);
      } catch {
        /* draft table may be missing — ignore */
      }
    }
    if (touched > 0) added++;
    else skipped++;
  }

  return { added, skipped, backend: "pay-table" };
}

export async function releaseMostamariPayHolds(opts: {
  trId: number;
  keys: MostamariPayHoldKey[];
  heldBy?: string | null;
}): Promise<{ released: number; backend: Backend }> {
  if (!targetAllowsWrites()) {
    throw new Error(
      "آزادسازی برگشتی نیاز به هدف نوشتنی دارد — تولید (155) با PAYDISK_HQ_WRITES",
    );
  }
  await ensureMostamariNotPaidColumns();
  const keys = opts.keys
    .map((k) => ({
      personId: Number(k.personId),
      accountNumber: normalizeAcc(k.accountNumber),
    }))
    .filter((k) => Number.isFinite(k.personId) && k.personId > 0);
  if (!keys.length) return { released: 0, backend: "pay-table" };

  const pool = await getWritePool();
  const tables = await payTablesForTr(opts.trId);
  let released = 0;

  for (const k of keys) {
    let touched = 0;
    for (const table of tables) {
      const req = pool.request();
      req.timeout = 60_000;
      req.input("trId", sql.Int, opts.trId);
      req.input("personId", sql.BigInt, k.personId);
      req.input("acc", sql.NVarChar, k.accountNumber);
      try {
        const rs = await req.query(`
          UPDATE ${table}
          SET ${IS_NOT_PAID_COL} = 0,
              ${NOT_PAID_REASON_COL} = NULL,
              ${NOT_PAID_REVIEWED_COL} = 0
          WHERE TransactionId = @trId
            AND PersonId = @personId
            AND LTRIM(RTRIM(AccountNumber)) = @acc
            AND ISNULL(${IS_NOT_PAID_COL}, 0) = 1;
          SELECT @@ROWCOUNT AS n;
        `);
        touched += Number(rs.recordset[0]?.n || 0);
      } catch {
        /* ignore missing draft */
      }
    }
    if (touched > 0) released++;
  }

  return { released, backend: "pay-table" };
}

export async function markMostamariPayHoldsAssessed(opts: {
  ids?: string[];
  trId?: number;
}): Promise<{ updated: number; backend: Backend }> {
  if (!targetAllowsWrites()) {
    throw new Error(
      "ثبت بررسی برگشتی نیاز به هدف نوشتنی دارد — تولید (155) با PAYDISK_HQ_WRITES",
    );
  }
  await ensureMostamariNotPaidColumns();
  const pool = await getWritePool();
  let updated = 0;

  if (opts.ids?.length) {
    for (const id of opts.ids) {
      const payId = Number(id);
      if (!Number.isFinite(payId) || payId <= 0) continue;
      for (const table of [
        "dbo.PayedContinusPayment",
        "dbo.PayedContinusPayment_Draft",
      ] as const) {
        const req = pool.request();
        req.input("id", sql.BigInt, payId);
        try {
          const rs = await req.query(`
            UPDATE ${table}
            SET ${NOT_PAID_REVIEWED_COL} = 1
            WHERE Id = @id AND ISNULL(${IS_NOT_PAID_COL}, 0) = 1;
            SELECT @@ROWCOUNT AS n;
          `);
          updated += Number(rs.recordset[0]?.n || 0);
        } catch {
          /* ignore */
        }
      }
    }
    return { updated, backend: "pay-table" };
  }

  if (opts.trId && opts.trId > 0) {
    const tables = await payTablesForTr(opts.trId);
    for (const table of tables) {
      const req = pool.request();
      req.input("trId", sql.Int, opts.trId);
      try {
        const rs = await req.query(`
          UPDATE ${table}
          SET ${NOT_PAID_REVIEWED_COL} = 1
          WHERE TransactionId = @trId AND ISNULL(${IS_NOT_PAID_COL}, 0) = 1;
          SELECT @@ROWCOUNT AS n;
        `);
        updated += Number(rs.recordset[0]?.n || 0);
      } catch {
        /* ignore */
      }
    }
  }

  return { updated, backend: "pay-table" };
}

export function isRowHeld(
  holdKeys: Set<string>,
  personId: unknown,
  accountNumber: unknown,
) {
  return holdKeys.has(holdKey(Number(personId), normalizeAcc(accountNumber)));
}

export { holdKey as mostamariHoldKey };
