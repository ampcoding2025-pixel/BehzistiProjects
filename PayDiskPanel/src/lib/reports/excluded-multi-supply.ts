/**
 * Browse people excluded from یارانه supply 2 because they also have
 * open مستمری 37, 40, or 43. Rows live in dbo.PersonsWithMultipleSupplyId.
 */
import { ensureActiveTarget, getReadPool, getSqlTypes } from "@/lib/db/pool";
import { MOSTAMARI_TYPES } from "@/lib/mostamari/types";
import { PERSONS_WITH_MULTIPLE_SUPPLY_TABLE } from "@/lib/lab/persons-with-multiple-supply-id";

export const EXCLUDED_MULTI_SUPPLY_PAGE_SIZE = 20;

export type ExcludedMultiSupplyFilters = {
  q?: string;
  transactionId?: number | null;
  nid?: string;
  firstName?: string;
  lastName?: string;
  center?: string;
  mostamariSupplyId?: number | null;
};

export type ExcludedMultiSupplyReportRow = {
  id: number;
  transactionId: number;
  personId: number;
  firstName: string;
  lastName: string;
  nid: string;
  yaraneSupplyId: number;
  mostamariSupplies: string;
  center: string;
  city: string;
  tel: string;
  money: number | null;
  movedAt: string | null;
};

function str(v: unknown): string {
  if (v == null) return "";
  return String(v).trim();
}

function num(v: unknown): number | null {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function isoDateTime(v: unknown): string | null {
  if (v == null || v === "") return null;
  if (v instanceof Date && !Number.isNaN(v.getTime())) return v.toISOString();
  return String(v);
}

function supplyLabel(ids: string): string {
  return ids
    .split(",")
    .map((part) => Number(part))
    .filter((n) => n === 37 || n === 40 || n === 43)
    .map((id) => {
      const hit = MOSTAMARI_TYPES.find((t) => t.supplyLocationId === id);
      return hit ? `#${id} ${hit.shortFa}` : `#${id}`;
    })
    .join("، ");
}

async function tableReady(): Promise<boolean> {
  await ensureActiveTarget();
  const pool = await getReadPool();
  const rs = await pool.request().query(`
    SELECT CASE WHEN OBJECT_ID(N'${PERSONS_WITH_MULTIPLE_SUPPLY_TABLE}', N'U') IS NOT NULL
      THEN 1 ELSE 0 END AS ok
  `);
  return Number(rs.recordset[0]?.ok) === 1;
}

export function parseExcludedMultiSupplyFilters(
  sp: URLSearchParams,
): ExcludedMultiSupplyFilters {
  const tr = Number(sp.get("transactionId") || sp.get("trId") || 0);
  const supply = Number(sp.get("mostamariSupplyId") || 0);
  return {
    q: (sp.get("q") || "").trim() || undefined,
    transactionId: Number.isFinite(tr) && tr > 0 ? tr : null,
    nid: (sp.get("nid") || "").trim() || undefined,
    firstName: (sp.get("firstName") || "").trim() || undefined,
    lastName: (sp.get("lastName") || "").trim() || undefined,
    center: (sp.get("center") || "").trim() || undefined,
    mostamariSupplyId:
      supply === 37 || supply === 40 || supply === 43 ? supply : null,
  };
}

function bindFilters(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  req: any,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  sql: any,
  f: ExcludedMultiSupplyFilters,
): string {
  const parts = ["1=1"];
  if (f.q) {
    req.input("q", sql.NVarChar, `%${f.q}%`);
    parts.push(`(
      x.FirstName LIKE @q OR x.LastName LIKE @q OR x.NID LIKE @q
      OR x.CenterTitle LIKE @q OR CAST(x.TransactionId AS nvarchar(20)) LIKE @q
    )`);
  }
  if (f.transactionId) {
    req.input("trId", sql.Int, f.transactionId);
    parts.push("x.TransactionId = @trId");
  }
  if (f.nid) {
    req.input("nid", sql.NVarChar, `%${f.nid}%`);
    parts.push("x.NID LIKE @nid");
  }
  if (f.firstName) {
    req.input("firstName", sql.NVarChar, `%${f.firstName}%`);
    parts.push("x.FirstName LIKE @firstName");
  }
  if (f.lastName) {
    req.input("lastName", sql.NVarChar, `%${f.lastName}%`);
    parts.push("x.LastName LIKE @lastName");
  }
  if (f.center) {
    req.input("center", sql.NVarChar, `%${f.center}%`);
    parts.push("x.CenterTitle LIKE @center");
  }
  if (f.mostamariSupplyId) {
    req.input("supplyId", sql.Int, f.mostamariSupplyId);
    parts.push(
      `N',' + REPLACE(ISNULL(x.MostamariSupplyIds, N''), N' ', N'') + N',' LIKE N'%,' + CAST(@supplyId AS nvarchar(10)) + N',%'`,
    );
  }
  return parts.join(" AND ");
}

export async function browseExcludedMultiSupply(opts: {
  page?: number;
  pageSize?: number;
  filters?: ExcludedMultiSupplyFilters;
}) {
  const pageSize = Math.min(
    100,
    Math.max(1, opts.pageSize || EXCLUDED_MULTI_SUPPLY_PAGE_SIZE),
  );
  const page = Math.max(1, opts.page || 1);
  const offset = (page - 1) * pageSize;
  if (!(await tableReady())) {
    return { ok: true as const, rows: [], page, pageSize, total: 0, totalPages: 1 };
  }
  const pool = await getReadPool();
  const sql = await getSqlTypes();
  const countReq = pool.request();
  const pageReq = pool.request();
  const where = bindFilters(countReq, sql, opts.filters || {});
  bindFilters(pageReq, sql, opts.filters || {});
  pageReq.input("offset", sql.Int, offset);
  pageReq.input("pageSize", sql.Int, pageSize);
  const fromSql = `
    FROM ${PERSONS_WITH_MULTIPLE_SUPPLY_TABLE} AS x WITH (NOLOCK)
    LEFT JOIN dbo.Center AS cntr WITH (NOLOCK) ON cntr.CenterId = x.CenterId
    LEFT JOIN dbo.City AS city WITH (NOLOCK) ON city.CityId = cntr.CityID
    WHERE ${where}
  `;
  const [countRs, rs] = await Promise.all([
    countReq.query(`SELECT COUNT_BIG(1) AS Total ${fromSql}`),
    pageReq.query(`
      SELECT
        x.Id,
        x.TransactionId,
        x.PersonId,
        x.FirstName,
        x.LastName,
        x.NID,
        x.YaraneSupplyId,
        x.MostamariSupplyIds,
        x.CenterTitle,
        x.UniverseSubsidy,
        x.MovedAt,
        LTRIM(RTRIM(ISNULL(city.CityTitle, N''))) AS CityTitle,
        LTRIM(RTRIM(ISNULL(cntr.Tel, N''))) AS Tel
      ${fromSql}
      ORDER BY x.TransactionId DESC, x.LastName, x.FirstName, x.Id
      OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY
    `),
  ]);
  const total = Number(countRs.recordset[0]?.Total || 0);
  const rows: ExcludedMultiSupplyReportRow[] = (
    rs.recordset as Record<string, unknown>[]
  ).map((r) => ({
    id: Number(r.Id) || 0,
    transactionId: Number(r.TransactionId) || 0,
    personId: Number(r.PersonId) || 0,
    firstName: str(r.FirstName),
    lastName: str(r.LastName),
    nid: str(r.NID),
    yaraneSupplyId: Number(r.YaraneSupplyId) || 2,
    mostamariSupplies: supplyLabel(str(r.MostamariSupplyIds)),
    center: str(r.CenterTitle),
    city: str(r.CityTitle),
    tel: str(r.Tel),
    money: num(r.UniverseSubsidy),
    movedAt: isoDateTime(r.MovedAt),
  }));
  return {
    ok: true as const,
    rows,
    page,
    pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / pageSize) || 1),
  };
}
