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

/** Prefer IT when populated for this TrId; else dbo (nursing supplies 37/40 skip IT sync). */
async function resolveListSourceForTr(
  trId: number,
  preferDraft: boolean,
): Promise<ListSource> {
  if (preferDraft) return "dbo";
  let list = await resolveListSource();
  if (!isItList(list)) return list;
  try {
    const probePool = targetAllowsWrites()
      ? await getWritePool()
      : await getReadPool();
    const itTable = payFromSql(list, false);
    const probe = await probePool
      .request()
      .input("id", sql.Int, trId)
      .query(`
        SELECT CASE WHEN EXISTS (
          SELECT 1 FROM ${itTable} WITH (NOLOCK) WHERE TransactionId = @id
        ) THEN 1 ELSE 0 END AS ok
      `);
    if (Number(probe.recordset[0]?.ok) !== 1) return "dbo";
  } catch {
    return "dbo";
  }
  return list;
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

/** Column filters for step-8 pay list (LIKE / equality). */
export type MostamariOpsPayListFilters = {
  nid?: string | null;
  birthDate?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  /** "1" | "0" */
  isIranian?: string | null;
  bank?: string | null;
  province?: string | null;
  city?: string | null;
  center?: string | null;
  accountNumber?: string | null;
  sheba?: string | null;
  receiverNid?: string | null;
  money?: string | null;
  marhaleFilter?: string | null;
  mobile?: string | null;
  madadjotype?: string | null;
  khanevarDim?: string | null;
  personId?: string | null;
};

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

function trimOrNull(v: string | null | undefined) {
  const s = (v || "").trim();
  return s || null;
}

type SqlRequest = {
  input: (name: string, type: unknown, value: unknown) => unknown;
};

function bindPayListFilters(
  req: SqlRequest,
  filters: MostamariOpsPayListFilters | null | undefined,
  opts: {
    list: ListSource;
    ibnSrc: IbnSource;
    marhale: string;
  },
): { joins: string; preds: string; needsIbn: boolean } {
  const f = filters || {};
  const nid = trimOrNull(f.nid);
  const birthDate = trimOrNull(f.birthDate);
  const firstName = trimOrNull(f.firstName);
  const lastName = trimOrNull(f.lastName);
  const isIranian =
    f.isIranian === "1" || f.isIranian === "0" ? f.isIranian : null;
  const bank = trimOrNull(f.bank);
  const province = trimOrNull(f.province);
  const city = trimOrNull(f.city);
  const center = trimOrNull(f.center);
  const accountNumber = trimOrNull(f.accountNumber);
  const sheba = trimOrNull(f.sheba);
  const receiverNid = trimOrNull(f.receiverNid);
  const money = trimOrNull(f.money);
  const marhaleFilter = trimOrNull(f.marhaleFilter);
  const mobile = trimOrNull(f.mobile);
  const madadjotype = trimOrNull(f.madadjotype);
  const khanevarDim = trimOrNull(f.khanevarDim);
  const personId = trimOrNull(f.personId);

  const needPerson =
    !!(nid || birthDate || firstName || lastName || isIranian || mobile);
  const needGeo = !!(province || city || center);
  const needIbn = !!sheba;
  const needCp = !isItList(opts.list) && !!receiverNid;

  const joins: string[] = [];
  const preds: string[] = [];

  if (needPerson) {
    joins.push(
      `INNER JOIN dbo.Person AS pfilter WITH (NOLOCK) ON l.PersonId = pfilter.ID`,
    );
  }
  if (needGeo) {
    joins.push(
      `INNER JOIN dbo.Center AS cfilter WITH (NOLOCK) ON l.CenterRegistrarId = cfilter.CenterId`,
      `INNER JOIN dbo.City AS cityf WITH (NOLOCK) ON cfilter.CityID = cityf.CityId`,
      `INNER JOIN dbo.Province AS provf WITH (NOLOCK) ON cityf.ProvinceId = provf.ProvinceId`,
    );
  }
  if (needCp) {
    joins.push(
      `LEFT JOIN dbo.ContinusPayment AS cpfilter WITH (NOLOCK)
         ON cpfilter.PersonId = l.PersonId
        AND cpfilter.ContinusPaymentSupplyLocationId = l.SupplyLocationId`,
    );
  }

  if (nid) {
    req.input("fNid", sql.NVarChar(40), `%${nid}%`);
    preds.push(`AND CAST(pfilter.NID AS nvarchar(30)) LIKE @fNid`);
  }
  if (birthDate) {
    req.input("fBirth", sql.NVarChar(10), birthDate.slice(0, 10));
    preds.push(`AND CAST(pfilter.BirthDate AS date) = CAST(@fBirth AS date)`);
  }
  if (firstName) {
    req.input("fFn", sql.NVarChar(80), `%${firstName}%`);
    preds.push(`AND pfilter.FirstName LIKE @fFn`);
  }
  if (lastName) {
    req.input("fLn", sql.NVarChar(80), `%${lastName}%`);
    preds.push(`AND pfilter.LastName LIKE @fLn`);
  }
  if (isIranian) {
    req.input("fIran", sql.Bit, isIranian === "1" ? 1 : 0);
    preds.push(`AND ISNULL(pfilter.IsIranian, 0) = @fIran`);
  }
  if (mobile) {
    req.input("fMobile", sql.NVarChar(40), `%${mobile}%`);
    preds.push(`AND CAST(pfilter.Cellphone AS nvarchar(40)) LIKE @fMobile`);
  }
  if (bank) {
    req.input("fBank", sql.NVarChar(80), `%${bank}%`);
    // Bank column is a fixed ops alias on this list.
    preds.push(`AND ${"N'رفاه کارگران'"} LIKE @fBank`);
  }
  if (province) {
    req.input("fProv", sql.NVarChar(120), `%${province}%`);
    preds.push(`AND provf.ProvinceTitle LIKE @fProv`);
  }
  if (city) {
    req.input("fCity", sql.NVarChar(120), `%${city}%`);
    preds.push(`AND cityf.CityTitle LIKE @fCity`);
  }
  if (center) {
    req.input("fCenter", sql.NVarChar(120), `%${center}%`);
    preds.push(`AND cfilter.CenterTitle LIKE @fCenter`);
  }
  if (accountNumber) {
    req.input("fAcc", sql.NVarChar(50), `%${accountNumber}%`);
    preds.push(`AND LTRIM(RTRIM(l.AccountNumber)) LIKE @fAcc`);
  }
  if (sheba) {
    req.input("fSheba", sql.NVarChar(40), `%${sheba}%`);
    preds.push(`AND ${ibnShebaExpr(opts.ibnSrc)} LIKE @fSheba`);
  }
  if (receiverNid) {
    req.input("fRecv", sql.NVarChar(40), `%${receiverNid}%`);
    if (isItList(opts.list)) {
      preds.push(`AND LTRIM(RTRIM(l.ReceiverNID)) LIKE @fRecv`);
    } else {
      preds.push(
        `AND COALESCE(NULLIF(LTRIM(RTRIM(cpfilter.ReceiverNID)), N''), N'') LIKE @fRecv`,
      );
    }
  }
  if (money) {
    req.input("fMoney", sql.NVarChar(40), `%${money}%`);
    preds.push(`AND CAST(l.Money AS nvarchar(40)) LIKE @fMoney`);
  }
  if (marhaleFilter) {
    req.input("fMarhale", sql.NVarChar(40), `%${marhaleFilter}%`);
    // Marhale is constant per txn — compare against bound @marhale literal.
    preds.push(`AND (@marhale LIKE @fMarhale)`);
  }
  if (madadjotype) {
    req.input("fMadad", sql.NVarChar(40), `%${madadjotype}%`);
    preds.push(`AND CAST(l.SupplyLocationId AS nvarchar(40)) LIKE @fMadad`);
  }
  if (khanevarDim) {
    req.input("fKh", sql.NVarChar(40), `%${khanevarDim}%`);
    preds.push(`AND CAST(l.FamilyCount AS nvarchar(40)) LIKE @fKh`);
  }
  if (personId) {
    req.input("fPid", sql.NVarChar(40), `%${personId}%`);
    preds.push(`AND CAST(l.PersonId AS nvarchar(40)) LIKE @fPid`);
  }

  return {
    joins: joins.join("\n"),
    preds: preds.join("\n"),
    needsIbn: needIbn,
  };
}

export async function queryMostamariOpsPayListPage(opts: {
  trId: number;
  offset: number;
  /** Fetch this many (+ optionally caller slices). */
  fetchN: number;
  marhale: string;
  ibnScope?: MostamariOpsListIbnScope;
  /** NID / name / PersonId search (optional). */
  q?: string | null;
  filters?: MostamariOpsPayListFilters | null;
  /**
   * Exclude these PersonId|AccountNumber keys from the pay set
   * (active «برگشتی / عدم پرداخت» holds).
   */
  excludeHoldKeys?: Set<string> | null;
  /** Post-Moheb draft list: hide rows saved as برگشتی از محب. */
  excludeMoheb?: boolean;
}): Promise<{
  rows: Record<string, unknown>[];
  listSource: ListSource;
  ibnSource: IbnSource;
}> {
  const payResolved = await resolveMostamariPayTable(
    opts.trId,
    opts.excludeMoheb ? { preferDraft: true } : undefined,
  );
  const preferDraft = payResolved.includes("_Draft");
  const mohebPred = opts.excludeMoheb
    ? await import("@/lib/lab/moheb-return").then((m) =>
        m.mohebReturnDraftFilter("mostamari", payResolved, "l"),
      )
    : "";
  // Draft has no IT mirror — always dbo. Live: IT only when this TrId is synced.
  const list = await resolveListSourceForTr(opts.trId, preferDraft);
  let ibn = await resolveIbnSource();
  const scope = opts.ibnScope || "all";
  const q = (opts.q || "").trim();
  const exclude = opts.excludeHoldKeys;

  // IT mirror needs write login; dbo path (ContinusPayment.ReceiverNID) works on read.
  const pool =
    isItList(list) && targetAllowsWrites()
      ? await getWritePool()
      : await getReadPool();

  const run = async (ibnSrc: IbnSource, listSrc: ListSource) => {
    const scopePred = ibnScopeSql(scope, ibnSrc);
    const req = pool.request();
    req.timeout = 120_000;
    req.input("id", sql.Int, opts.trId);
    req.input("offset", sql.Int, opts.offset);
    req.input("fetchN", sql.Int, opts.fetchN);
    req.input("marhale", sql.NVarChar(40), opts.marhale || "");
    if (q) req.input("q", sql.NVarChar(80), `%${q}%`);

    const fromPay = payFromSql(listSrc, preferDraft);
    const fromIbn = ibnTableSql(ibnSrc);
    const it = isItList(listSrc);
    const orderBy = it ? "l.PersonId DESC, l.AccountNumber" : "l.Id DESC";
    const cpJoin = it
      ? ""
      : `LEFT JOIN dbo.ContinusPayment AS cp WITH (NOLOCK)
           ON cp.PersonId = l.PersonId
          AND cp.ContinusPaymentSupplyLocationId = l.SupplyLocationId`;
    const searchJoin = q
      ? `INNER JOIN dbo.Person AS psearch WITH (NOLOCK) ON l.PersonId = psearch.ID`
      : "";
    const searchPred = q
      ? `AND (
           CAST(psearch.NID AS nvarchar(30)) LIKE @q
           OR psearch.FirstName LIKE @q
           OR psearch.LastName LIKE @q
           OR CAST(l.PersonId AS nvarchar(30)) LIKE @q
         )`
      : "";

    const bound = bindPayListFilters(req, opts.filters, {
      list: listSrc,
      ibnSrc,
      marhale: opts.marhale || "",
    });

    // Build VALUES list for hold exclusions (cap 2000 keys).
    let excludeJoin = "";
    let excludePred = "";
    if (exclude && exclude.size > 0) {
      const pairs: string[] = [];
      let i = 0;
      for (const key of exclude) {
        if (i >= 2000) break;
        const bar = key.indexOf("|");
        const pid = Number(bar >= 0 ? key.slice(0, bar) : key);
        const acc = bar >= 0 ? key.slice(bar + 1) : "";
        if (!Number.isFinite(pid)) continue;
        const pName = `exP${i}`;
        const aName = `exA${i}`;
        req.input(pName, sql.BigInt, pid);
        req.input(aName, sql.NVarChar(50), acc);
        pairs.push(`(CAST(@${pName} AS bigint), CAST(@${aName} AS nvarchar(50)))`);
        i++;
      }
      if (pairs.length) {
        excludeJoin = `LEFT JOIN (VALUES ${pairs.join(",")}) AS ex(PersonId, AccountNumber)
          ON ex.PersonId = l.PersonId
         AND ex.AccountNumber = LTRIM(RTRIM(l.AccountNumber))`;
        excludePred = "AND ex.PersonId IS NULL";
      }
    }

    const ibnJoinNeeded = scope !== "all" || bound.needsIbn;
    const ibnJoin = ibnJoinNeeded
      ? `LEFT JOIN ${fromIbn} AS i WITH (NOLOCK)
           ON LTRIM(RTRIM(i.AccountNumber)) = LTRIM(RTRIM(l.AccountNumber))`
      : "";

    return req.query(`
      ;WITH page_keys AS (
        SELECT
          ${it ? "l.PersonId, l.AccountNumber" : "l.Id"}
        FROM ${fromPay} AS l WITH (NOLOCK)
        ${searchJoin}
        ${bound.joins}
        ${ibnJoin}
        ${excludeJoin}
        WHERE l.TransactionId = @id
          ${scopePred}
          ${searchPred}
          ${bound.preds}
          ${excludePred}
          ${mohebPred}
        ORDER BY ${orderBy}
        OFFSET @offset ROWS FETCH NEXT @fetchN ROWS ONLY
      )
      SELECT
        ${opsListSelectSql(listSrc, ibnSrc)}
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
    rs = await run(ibn, list);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    // Stale cache / wrong Calculate schema → fall back to IBN_AccountNumber
    if (
      ibn === "calc" &&
      /Invalid column name ['"]?(IBN|ShebaNumber)['"]?/i.test(msg)
    ) {
      cachedIbnSource = "ibn";
      ibn = "ibn";
      rs = await run(ibn, list);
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
  opts?: {
    q?: string | null;
    excludeHoldKeys?: Set<string> | null;
    excludeMoheb?: boolean;
  },
): Promise<number> {
  const payResolved = await resolveMostamariPayTable(
    trId,
    opts?.excludeMoheb ? { preferDraft: true } : undefined,
  );
  const preferDraft = payResolved.includes("_Draft");
  const mohebPred = opts?.excludeMoheb
    ? await import("@/lib/lab/moheb-return").then((m) =>
        m.mohebReturnDraftFilter("mostamari", payResolved, "l"),
      )
    : "";
  const list = await resolveListSourceForTr(trId, preferDraft);
  const ibn = await resolveIbnSource();
  const scopePred = ibnScopeSql(ibnScope, ibn);
  const pool =
    isItList(list) && targetAllowsWrites()
      ? await getWritePool()
      : await getReadPool();
  const req = pool.request();
  req.timeout = 120_000;
  req.input("id", sql.Int, trId);
  const q = (opts?.q || "").trim();
  if (q) req.input("q", sql.NVarChar(80), `%${q}%`);
  const needsIbn = ibnScope !== "all";
  const fromPay = payFromSql(list, preferDraft);
  const fromIbn = ibnTableSql(ibn);
  const searchJoin = q
    ? `INNER JOIN dbo.Person AS psearch WITH (NOLOCK) ON l.PersonId = psearch.ID`
    : "";
  const searchPred = q
    ? `AND (
         CAST(psearch.NID AS nvarchar(30)) LIKE @q
         OR psearch.FirstName LIKE @q
         OR psearch.LastName LIKE @q
         OR CAST(l.PersonId AS nvarchar(30)) LIKE @q
       )`
    : "";
  let excludeJoin = "";
  let excludePred = "";
  const exclude = opts?.excludeHoldKeys;
  if (exclude && exclude.size > 0) {
    const pairs: string[] = [];
    let i = 0;
    for (const key of exclude) {
      if (i >= 2000) break;
      const bar = key.indexOf("|");
      const pid = Number(bar >= 0 ? key.slice(0, bar) : key);
      const acc = bar >= 0 ? key.slice(bar + 1) : "";
      if (!Number.isFinite(pid)) continue;
      const pName = `exP${i}`;
      const aName = `exA${i}`;
      req.input(pName, sql.BigInt, pid);
      req.input(aName, sql.NVarChar(50), acc);
      pairs.push(`(CAST(@${pName} AS bigint), CAST(@${aName} AS nvarchar(50)))`);
      i++;
    }
    if (pairs.length) {
      excludeJoin = `LEFT JOIN (VALUES ${pairs.join(",")}) AS ex(PersonId, AccountNumber)
        ON ex.PersonId = l.PersonId
       AND ex.AccountNumber = LTRIM(RTRIM(l.AccountNumber))`;
      excludePred = "AND ex.PersonId IS NULL";
    }
  }
  const rs = await req.query(`
    SELECT COUNT_BIG(*) AS total
    FROM ${fromPay} AS l WITH (NOLOCK)
    ${searchJoin}
    ${
      needsIbn
        ? `LEFT JOIN ${fromIbn} AS i WITH (NOLOCK)
             ON LTRIM(RTRIM(i.AccountNumber)) = LTRIM(RTRIM(l.AccountNumber))`
        : ""
    }
    ${excludeJoin}
    WHERE l.TransactionId = @id
      ${needsIbn ? scopePred : ""}
      ${searchPred}
      ${excludePred}
      ${mohebPred}
  `);
  return Number(rs.recordset[0]?.total || 0);
}
