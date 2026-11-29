import { getReadPool, getWritePool, sql, targetAllowsWrites } from "@/lib/db/pool";
import { resolveMostamariPayTable } from "@/lib/lab/calc-draft";
import { isoToShamsi, JALALI_MONTHS_FA } from "@/lib/shamsi";

export {
  MOSTAMARI_OPS_LIST_COLS,
  MOSTAMARI_OPS_LIST_COL_FA,
  type MostamariOpsListCol,
} from "@/lib/mostamari/ops-list-cols";

/** Ops Marhale literal style: شهریور1405 */
export function formatMostamariMarhale(isoYmd: string | null | undefined): string {
  if (!isoYmd) return "";
  const parts = isoToShamsi(String(isoYmd).slice(0, 10));
  if (!parts) return "";
  const month = JALALI_MONTHS_FA[parts.jm - 1] || "";
  return `${month}${parts.jy}`;
}

/** it-new / it = IT mirror (ReceiverNID filled); dbo = Payed + ContinusPayment join. */
type ListSource = "it-new" | "it" | "dbo";
type IbnSource = "calc" | "ibn";

let cachedListSource: ListSource | null = null;
let cachedIbnSource: IbnSource | null = null;

async function resolveListSource(): Promise<ListSource> {
  if (cachedListSource) return cachedListSource;
  // Prefer write pool — read login often cannot SELECT IT.dbo.*.
  const pool = targetAllowsWrites() ? await getWritePool() : await getReadPool();
  try {
    const rs = await pool.request().query(`
      SELECT
        CASE WHEN OBJECT_ID(N'IT.dbo.tbl_PayedContinusPayment_ReceiverNID_New', N'U') IS NOT NULL
          THEN 1 ELSE 0 END AS has_new,
        CASE WHEN OBJECT_ID(N'IT.dbo.tbl_PayedContinusPayment_ReceiverNID', N'U') IS NOT NULL
          THEN 1 ELSE 0 END AS has_old
    `);
    const hasNew = Number(rs.recordset[0]?.has_new) === 1;
    const hasOld = Number(rs.recordset[0]?.has_old) === 1;
    // Probe SELECT access — OBJECT_ID can succeed without SELECT rights.
    if (hasNew || hasOld) {
      const probeTable = hasNew
        ? "IT.dbo.tbl_PayedContinusPayment_ReceiverNID_New"
        : "IT.dbo.tbl_PayedContinusPayment_ReceiverNID";
      try {
        await pool.request().query(`SELECT TOP (0) ReceiverNID FROM ${probeTable}`);
        cachedListSource = hasNew ? "it-new" : "it";
        return cachedListSource;
      } catch {
        /* fall through to dbo */
      }
    }
    cachedListSource = "dbo";
  } catch {
    cachedListSource = "dbo";
  }
  return cachedListSource;
}

async function resolveIbnSource(): Promise<IbnSource> {
  if (cachedIbnSource) return cachedIbnSource;
  const pool = await getReadPool();
  try {
    // Prefer Calculate: ShebaNumber (prod) or legacy IBN column.
    const rs = await pool.request().query(`
      SELECT CASE
        WHEN OBJECT_ID(N'dbo.IBN_AccountNumber_Calculate', N'U') IS NOT NULL
         AND (
           COL_LENGTH(N'dbo.IBN_AccountNumber_Calculate', N'ShebaNumber') IS NOT NULL
           OR COL_LENGTH(N'dbo.IBN_AccountNumber_Calculate', N'IBN') IS NOT NULL
         )
        THEN 1 ELSE 0 END AS ok
    `);
    cachedIbnSource =
      Number(rs.recordset[0]?.ok) === 1 ? "calc" : "ibn";
  } catch {
    cachedIbnSource = "ibn";
  }
  return cachedIbnSource;
}

function ibnTableSql(ibn: IbnSource) {
  return ibn === "calc"
    ? "dbo.IBN_AccountNumber_Calculate"
    : "dbo.IBN_AccountNumber";
}

/** Calculate uses ShebaNumber; legacy uses IBN. */
function ibnShebaExpr(ibn: IbnSource, alias = "i") {
  return ibn === "calc"
    ? `LTRIM(RTRIM(${alias}.ShebaNumber))`
    : `LTRIM(RTRIM(${alias}.IBN))`;
}

function ibnShebaPresentSql(ibn: IbnSource, alias = "i") {
  const col = ibn === "calc" ? `${alias}.ShebaNumber` : `${alias}.IBN`;
  return `${col} IS NOT NULL AND LTRIM(RTRIM(${col})) <> N'' AND LOWER(LTRIM(RTRIM(${col}))) <> N'null'`;
}

function ibnShebaMissingSql(ibn: IbnSource, alias = "i") {
  const col = ibn === "calc" ? `${alias}.ShebaNumber` : `${alias}.IBN`;
  return `(${col} IS NULL OR LTRIM(RTRIM(${col})) = N'' OR LOWER(LTRIM(RTRIM(${col}))) = N'null')`;
}

function payFromSql(list: ListSource, preferDraft = false) {
  if (preferDraft) return "dbo.PayedContinusPayment_Draft";
  if (list === "it-new") return "IT.dbo.tbl_PayedContinusPayment_ReceiverNID_New";
  if (list === "it") return "IT.dbo.tbl_PayedContinusPayment_ReceiverNID";
  return "dbo.PayedContinusPayment";
}

function isItList(list: ListSource) {
  return list === "it-new" || list === "it";
}

/**
 * SELECT body with ops aliases. @marhale is bound as nvarchar.
 * NIDMadadjo = Person.NID (CID مددجو)
 * NIDSahebHesab = ReceiverNID (صاحب حساب) — never fall back to CID unless Receiver empty.
 */
function opsListSelectSql(list: ListSource, ibn: IbnSource): string {
  const receiverNid = isItList(list)
    ? `COALESCE(NULLIF(LTRIM(RTRIM(l.ReceiverNID)), N''), CAST(Person.NID AS nvarchar(30)))`
    : `COALESCE(NULLIF(LTRIM(RTRIM(cp.ReceiverNID)), N''), CAST(Person.NID AS nvarchar(30)))`;
  return `
    Person.NID AS NIDMadadjo,
    Person.BirthDate AS BirthDate,
    Person.FirstName AS FirstName,
    Person.LastName AS LastName,
    Person.IsIranian AS IsIranian,
    N'رفاه کارگران' AS Bank,
    Province.ProvinceTitle AS ProvinceTitle,
    City.CityTitle AS CityTitle,
    Center.CenterTitle AS CenterTitle,
    l.AccountNumber AS AccountNumber,
    ${ibnShebaExpr(ibn)} AS sheba,
    ${receiverNid} AS NIDSahebHesab,
    l.Money AS Money,
    @marhale AS Marhale,
    Person.Cellphone AS mobile,
    l.SupplyLocationId AS madadjotype,
    l.FamilyCount AS khanevar_dim,
    l.PersonId AS PersonId
  `;
}

export type MostamariOpsListIbnScope = "all" | "with-ibn" | "without-ibn";

function ibnScopeSql(
  scope: MostamariOpsListIbnScope,
  ibn: IbnSource,
): string {
  if (scope === "with-ibn") {
    return `AND ${ibnShebaPresentSql(ibn)}`;
  }
  if (scope === "without-ibn") {
    return `AND ${ibnShebaMissingSql(ibn)}`;
  }
  return "";
}

export async function queryMostamariOpsPayListPage(opts: {
  trId: number;
  offset: number;
  /** Fetch this many (+ optionally caller slices). */
  fetchN: number;
  marhale: string;
  ibnScope?: MostamariOpsListIbnScope;
}): Promise<{
  rows: Record<string, unknown>[];
  listSource: ListSource;
  ibnSource: IbnSource;
}> {
  const payResolved = await resolveMostamariPayTable(opts.trId);
  const preferDraft = payResolved.includes("_Draft");
  // Draft has no IT mirror — always dbo-shaped columns from draft/live Payed.
  const list: ListSource = preferDraft ? "dbo" : await resolveListSource();
  let ibn = await resolveIbnSource();
  const scope = opts.ibnScope || "all";
  // IT mirror needs write login; dbo path (ContinusPayment.ReceiverNID) works on read.
  const pool =
    isItList(list) && targetAllowsWrites()
      ? await getWritePool()
      : await getReadPool();

  const run = async (ibnSrc: IbnSource) => {
    const scopePred = ibnScopeSql(scope, ibnSrc);
    const req = pool.request();
    req.timeout = 120_000;
    req.input("id", sql.Int, opts.trId);
    req.input("offset", sql.Int, opts.offset);
    req.input("fetchN", sql.Int, opts.fetchN);
    req.input("marhale", sql.NVarChar(40), opts.marhale || "");

    const fromPay = payFromSql(list, preferDraft);
    const fromIbn = ibnTableSql(ibnSrc);
    const it = isItList(list);
    const orderBy = it ? "l.PersonId DESC, l.AccountNumber" : "l.Id DESC";
    const cpJoin = it
      ? ""
      : `LEFT JOIN dbo.ContinusPayment AS cp WITH (NOLOCK)
           ON cp.PersonId = l.PersonId
          AND cp.ContinusPaymentSupplyLocationId = l.SupplyLocationId`;

    return req.query(`
      ;WITH page_keys AS (
        SELECT
          ${it ? "l.PersonId, l.AccountNumber" : "l.Id"}
        FROM ${fromPay} AS l WITH (NOLOCK)
        ${
          scope !== "all"
            ? `LEFT JOIN ${fromIbn} AS i WITH (NOLOCK)
                 ON LTRIM(RTRIM(i.AccountNumber)) = LTRIM(RTRIM(l.AccountNumber))`
            : ""
        }
        WHERE l.TransactionId = @id
          ${scopePred}
        ORDER BY ${orderBy}
        OFFSET @offset ROWS FETCH NEXT @fetchN ROWS ONLY
      )
      SELECT
        ${opsListSelectSql(list, ibnSrc)}
      FROM page_keys pk
      INNER JOIN ${fromPay} AS l WITH (NOLOCK)
        ON ${
          it
            ? "l.PersonId = pk.PersonId AND LTRIM(RTRIM(l.AccountNumber)) = LTRIM(RTRIM(pk.AccountNumber)) AND l.TransactionId = @id"
            : "l.Id = pk.Id"
        }
      INNER JOIN dbo.Person WITH (NOLOCK) ON l.PersonId = Person.ID
      INNER JOIN dbo.Center WITH (NOLOCK) ON l.CenterRegistrarId = Center.CenterId
      INNER JOIN dbo.City WITH (NOLOCK) ON Center.CityID = City.CityId
      INNER JOIN dbo.Province WITH (NOLOCK) ON City.ProvinceId = Province.ProvinceId
      ${cpJoin}
      LEFT JOIN ${fromIbn} AS i WITH (NOLOCK)
        ON LTRIM(RTRIM(i.AccountNumber)) = LTRIM(RTRIM(l.AccountNumber))
      ORDER BY ${orderBy}
    `);
  };

  let rs;
  try {
    rs = await run(ibn);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    // Stale cache / wrong Calculate schema → fall back to IBN_AccountNumber
    if (
      ibn === "calc" &&
      /Invalid column name ['"]?(IBN|ShebaNumber)['"]?/i.test(msg)
    ) {
      cachedIbnSource = "ibn";
      ibn = "ibn";
      rs = await run(ibn);
    } else {
      throw err;
    }
  }

  return {
    rows: rs.recordset as Record<string, unknown>[],
    listSource: list,
    ibnSource: ibn,
  };
}

/** RelatedTo / RegistrationDate → Marhale for a transaction. */
export async function marhaleForMostamariTrId(trId: number): Promise<string> {
  const pool = await getReadPool();
  const req = pool.request();
  req.timeout = 30_000;
  req.input("id", sql.Int, trId);
  const rs = await req.query(`
    SELECT TOP (1) RelatedTo, RegistrationDate
    FROM dbo.PayedTransaction WITH (NOLOCK)
    WHERE Id = @id
  `);
  const row = rs.recordset[0] as
    | { RelatedTo?: unknown; RegistrationDate?: unknown }
    | undefined;
  const raw = row?.RelatedTo ?? row?.RegistrationDate;
  if (raw == null || raw === "") return "";
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    const y = raw.getFullYear();
    const m = String(raw.getMonth() + 1).padStart(2, "0");
    const d = String(raw.getDate()).padStart(2, "0");
    return formatMostamariMarhale(`${y}-${m}-${d}`);
  }
  const s = String(raw).trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return formatMostamariMarhale(m ? `${m[1]}-${m[2]}-${m[3]}` : s);
}

export async function countMostamariOpsPayList(
  trId: number,
  ibnScope: MostamariOpsListIbnScope = "all",
): Promise<number> {
  const payResolved = await resolveMostamariPayTable(trId);
  const preferDraft = payResolved.includes("_Draft");
  const list: ListSource = preferDraft ? "dbo" : await resolveListSource();
  const ibn = await resolveIbnSource();
  const scopePred = ibnScopeSql(ibnScope, ibn);
  const pool =
    isItList(list) && targetAllowsWrites()
      ? await getWritePool()
      : await getReadPool();
  const req = pool.request();
  req.timeout = 120_000;
  req.input("id", sql.Int, trId);
  const needsIbn = ibnScope !== "all";
  const fromPay = payFromSql(list, preferDraft);
  const fromIbn = ibnTableSql(ibn);
  const rs = await req.query(`
    SELECT COUNT_BIG(*) AS total
    FROM ${fromPay} AS l WITH (NOLOCK)
    ${
      needsIbn
        ? `LEFT JOIN ${fromIbn} AS i WITH (NOLOCK)
             ON LTRIM(RTRIM(i.AccountNumber)) = LTRIM(RTRIM(l.AccountNumber))`
        : ""
    }
    WHERE l.TransactionId = @id
      ${needsIbn ? scopePred : ""}
  `);
  return Number(rs.recordset[0]?.total || 0);
}
