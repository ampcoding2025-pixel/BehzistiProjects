/**
 * Paid people on one mostamari txn whose ContinusPayment rows still cover
 * more than one SupplyLocationId (EndDate open as of the txn date).
 * PayedContinusPayment itself keeps one row per person, so the supply list
 * comes from ContinusPayment. SQL Server here has no STRING_AGG.
 */
import { getReadPool, sql } from "@/lib/db/pool";
import { resolveMostamariPayTable } from "@/lib/lab/calc-draft";

export type MostamariMultiSupplyRow = {
  rowNo: number;
  personId: number;
  firstName: string;
  lastName: string;
  nid: string;
  /** Supply this transaction paid, e.g. "51" */
  paidSupplyId: string;
  /** Distinct open supply ids, ascending, e.g. "40، 53" */
  supplyIds: string;
  supplyCount: number;
  moneySum: number;
};

export type MostamariMultiSupplyReport = {
  ok: true;
  rows: MostamariMultiSupplyRow[];
  totalCount: number;
  preview: boolean;
  payTable: string;
  asOf: string;
};

const PREVIEW_CAP = 500;

function joinSupplyIds(ids: number[]): string {
  return [...new Set(ids.filter((n) => n > 0))]
    .sort((a, b) => a - b)
    .join("، ");
}

function toIsoDate(raw: unknown): string {
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return raw.toISOString().slice(0, 10);
  }
  const s = String(raw || "").trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  return new Date().toISOString().slice(0, 10);
}

export async function buildMostamariMultiSupplyReport(
  trId: number,
  opts?: { previewLimit?: number },
): Promise<MostamariMultiSupplyReport | null> {
  if (!Number.isFinite(trId) || trId <= 0) return null;
  const payTable = await resolveMostamariPayTable(trId);
  const pool = await getReadPool();
  const previewLimit =
    opts?.previewLimit != null && opts.previewLimit > 0
      ? Math.min(PREVIEW_CAP, Math.floor(opts.previewLimit))
      : PREVIEW_CAP;

  const hdr = await pool.request().input("id", sql.Int, trId).query(`
    SELECT RelatedTo, RegistrationDate
    FROM dbo.PayedTransaction WITH (NOLOCK)
    WHERE Id = @id
  `);
  const h = hdr.recordset[0];
  if (!h) return null;
  const asOf = toIsoDate(h.RelatedTo) || toIsoDate(h.RegistrationDate);

  const countReq = pool.request();
  countReq.timeout = 180_000;
  countReq.input("id", sql.Int, trId);
  countReq.input("asOf", sql.Date, asOf);
  const countRs = await countReq.query(`
    SELECT COUNT_BIG(*) AS cnt
    FROM (
      SELECT p.PersonId
      FROM ${payTable} AS p WITH (NOLOCK)
      INNER JOIN dbo.ContinusPayment AS cp WITH (NOLOCK)
        ON cp.PersonId = p.PersonId
      WHERE p.TransactionId = @id
        AND p.PersonId IS NOT NULL
        AND cp.ContinusPaymentSupplyLocationId IS NOT NULL
        AND (cp.EndDate IS NULL OR cp.EndDate >= @asOf)
      GROUP BY p.PersonId
      HAVING COUNT(DISTINCT cp.ContinusPaymentSupplyLocationId) > 1
    ) AS m
  `);
  const totalCount = Number(countRs.recordset[0]?.cnt || 0);
  if (totalCount <= 0) {
    return {
      ok: true,
      rows: [],
      totalCount: 0,
      preview: false,
      payTable,
      asOf,
    };
  }

  const req = pool.request();
  req.timeout = 180_000;
  req.input("id", sql.Int, trId);
  req.input("asOf", sql.Date, asOf);
  const rs = await req.query(`
    ;WITH paid AS (
      SELECT
        PersonId,
        MIN(SupplyLocationId) AS paidSupplyId,
        SUM(CONVERT(bigint, ISNULL(Money, 0))) AS moneySum
      FROM ${payTable} WITH (NOLOCK)
      WHERE TransactionId = @id
        AND PersonId IS NOT NULL
      GROUP BY PersonId
    ),
    multi AS (
      SELECT paid.PersonId
      FROM paid
      INNER JOIN dbo.ContinusPayment AS cp WITH (NOLOCK)
        ON cp.PersonId = paid.PersonId
      WHERE cp.ContinusPaymentSupplyLocationId IS NOT NULL
        AND (cp.EndDate IS NULL OR cp.EndDate >= @asOf)
      GROUP BY paid.PersonId
      HAVING COUNT(DISTINCT cp.ContinusPaymentSupplyLocationId) > 1
    )
    SELECT TOP (${previewLimit})
      multi.PersonId,
      LTRIM(RTRIM(ISNULL(Person.FirstName, N''))) AS FirstName,
      LTRIM(RTRIM(ISNULL(Person.LastName, N''))) AS LastName,
      LTRIM(RTRIM(ISNULL(Person.NID, N''))) AS NID,
      paid.paidSupplyId,
      paid.moneySum
    FROM multi
    INNER JOIN paid ON paid.PersonId = multi.PersonId
    INNER JOIN dbo.Person WITH (NOLOCK) ON Person.ID = multi.PersonId
    ORDER BY Person.LastName, Person.FirstName, multi.PersonId
  `);

  const raw = rs.recordset as Array<{
    PersonId: number;
    FirstName: string;
    LastName: string;
    NID: string;
    paidSupplyId: number;
    moneySum: number;
  }>;

  const personIds = raw
    .map((r) => Number(r.PersonId) || 0)
    .filter((n) => n > 0);
  const supplyByPerson = new Map<number, number[]>();
  if (personIds.length) {
    const sidReq = pool.request();
    sidReq.timeout = 120_000;
    sidReq.input("asOf", sql.Date, asOf);
    const sidRs = await sidReq.query(`
      SELECT DISTINCT PersonId, ContinusPaymentSupplyLocationId AS SupplyLocationId
      FROM dbo.ContinusPayment WITH (NOLOCK)
      WHERE PersonId IN (${personIds.join(",")})
        AND ContinusPaymentSupplyLocationId IS NOT NULL
        AND (EndDate IS NULL OR EndDate >= @asOf)
    `);
    for (const row of sidRs.recordset as Array<{
      PersonId: number;
      SupplyLocationId: number;
    }>) {
      const pid = Number(row.PersonId) || 0;
      const sid = Number(row.SupplyLocationId) || 0;
      if (!pid || !sid) continue;
      const list = supplyByPerson.get(pid) || [];
      list.push(sid);
      supplyByPerson.set(pid, list);
    }
  }

  const rows: MostamariMultiSupplyRow[] = raw.map((r, i) => {
    const personId = Number(r.PersonId) || 0;
    const ids = supplyByPerson.get(personId) || [];
    return {
      rowNo: i + 1,
      personId,
      firstName: String(r.FirstName || ""),
      lastName: String(r.LastName || ""),
      nid: String(r.NID || ""),
      paidSupplyId: String(Number(r.paidSupplyId) || ""),
      supplyIds: joinSupplyIds(ids),
      supplyCount: new Set(ids.filter((n) => n > 0)).size,
      moneySum: Number(r.moneySum) || 0,
    };
  });

  return {
    ok: true,
    rows,
    totalCount,
    preview: totalCount > rows.length,
    payTable,
    asOf,
  };
}
