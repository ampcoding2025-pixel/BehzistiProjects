import { getReadPool, sql } from "@/lib/db/pool";
import {
  resolveMostamariPayTable,
  resolveYaranePayTable,
} from "@/lib/lab/calc-draft";
import {
  fixShebaId,
  normalizeNationalId,
  normalizeShebaId,
  type SayahAccountOwnerType,
  type SayahMatchRequest,
} from "@/lib/sayah/tatbigh";

export type SayahCandidate = SayahMatchRequest & {
  id: string;
  label: string;
  accountNumber?: string;
  source: "mostamari-ibn" | "mostamari-pay" | "yarane-center";
};

function clampLimit(n: number, max = 100) {
  return Math.min(max, Math.max(1, Number(n) || 20));
}

/**
 * Pre-calculate gate: NID ↔ Sheba from IBN_AccountNumber (table already has NID).
 */
export async function loadMostamariIbnCandidates(
  limit = 40,
): Promise<{ candidates: SayahCandidate[]; totalEligible: number }> {
  const pool = await getReadPool();
  const top = clampLimit(limit);
  const req = pool.request();
  req.timeout = 60_000;

  const countRs = await pool.request().query(`
    SELECT COUNT_BIG(*) AS cnt
    FROM dbo.IBN_AccountNumber AS i WITH (NOLOCK)
    WHERE i.IBN IS NOT NULL
      AND LTRIM(RTRIM(i.IBN)) <> N''
      AND i.IBN <> N'null'
      AND i.NID IS NOT NULL
      AND LTRIM(RTRIM(i.NID)) <> N''
  `);
  const totalEligible = Number(countRs.recordset[0]?.cnt || 0);

  const rs = await req.query(`
    SELECT TOP (${top})
      i.row_id AS RowId,
      LTRIM(RTRIM(i.NID)) AS NID,
      LTRIM(RTRIM(i.AccountNumber)) AS AccountNumber,
      LTRIM(RTRIM(i.IBN)) AS ibn
    FROM dbo.IBN_AccountNumber AS i WITH (NOLOCK)
    WHERE i.IBN IS NOT NULL
      AND LTRIM(RTRIM(i.IBN)) <> N''
      AND i.IBN <> N'null'
      AND i.NID IS NOT NULL
      AND LTRIM(RTRIM(i.NID)) <> N''
    ORDER BY i.row_id DESC
  `);

  const candidates: SayahCandidate[] = [];
  for (const row of rs.recordset as Record<string, unknown>[]) {
    const nid = normalizeNationalId(String(row.NID || ""));
    const sheba = normalizeShebaId(String(row.ibn || ""));
    if (!nid || !sheba) continue;
    candidates.push({
      id: `ibn-${row.RowId}`,
      label: String(row.AccountNumber || row.RowId),
      accountNumber: String(row.AccountNumber || ""),
      source: "mostamari-ibn",
      accountOwnerType: "1",
      nationalId: nid,
      legalId: "0",
      shebaId: sheba,
    });
  }
  return { candidates, totalEligible };
}

/**
 * After calculate: Sheba ↔ صاحب حساب for this transaction.
 * Prefer ContinusPayment.ReceiverNID (matches IBN_AccountNumber.NID); Person.NID
 * is the مددجو CID and often differs when someone else owns the account.
 */
export async function loadMostamariPayCandidates(
  trId: number,
  limit = 40,
): Promise<{ candidates: SayahCandidate[]; totalEligible: number }> {
  const pool = await getReadPool();
  const top = clampLimit(limit);
  const payTable = await resolveMostamariPayTable(trId);

  // Cheap eligible estimate — avoid COUNT_BIG of LTRIM join on ~1.5M pay rows.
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
  req.timeout = 45_000;
  req.input("id", sql.Int, trId);
  // Equality join on AccountNumber (index-friendly); sample TOP only.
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

  const candidates: SayahCandidate[] = [];
  for (const row of rs.recordset as Record<string, unknown>[]) {
    // Owner id for Sheba: CP.ReceiverNID → Calculate.ReceiverNID → NationalCode → Person.NID
    const ownerRaw =
      String(row.ReceiverNID || "").trim() ||
      String(row.IbnReceiverNID || "").trim() ||
      String(row.IbnNationalCode || "").trim() ||
      String(row.PersonNID || "").trim();
    const nid = normalizeNationalId(ownerRaw);
    const sheba = normalizeShebaId(String(row.ibn || ""));
    if (!nid || !sheba) continue;
    candidates.push({
      id: `pay-${row.PersonId}`,
      label: `${row.FirstName || ""} ${row.LastName || ""}`.trim() || String(row.PersonId),
      accountNumber: String(row.AccountNumber || ""),
      source: "mostamari-pay",
      accountOwnerType: "1",
      nationalId: nid,
      legalId: "0",
      shebaId: sheba,
    });
  }
  return { candidates, totalEligible };
}

function mapYaraneCenterRows(
  rows: Array<Record<string, unknown>>,
): SayahCandidate[] {
  const candidates: SayahCandidate[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const fromIbn = fixShebaId(String(row.ibn || ""));
    const fromAcc = fixShebaId(String(row.Account || ""));
    const sheba = fromIbn.sheba || fromAcc.sheba;
    if (!sheba) continue;
    const isPersonal = Number(row.IsPersonal) === 1;
    const natRaw = String(row.NationalId || "").replace(/\D/g, "");
    if (!natRaw) continue;

    let accountOwnerType: SayahAccountOwnerType;
    let nationalId: string;
    let legalId: string;

    if (isPersonal && natRaw.length === 10) {
      accountOwnerType = "1";
      const nid = normalizeNationalId(natRaw);
      if (!nid) continue;
      nationalId = nid;
      legalId = "0";
    } else {
      // حقوقی (or NationalId not 10 digits) — شناسه ملی/حقوقی در legalId
      accountOwnerType = "2";
      nationalId = "0";
      legalId = natRaw;
    }

    const id = `c-${row.CenterId}`;
    if (seen.has(id)) continue;
    seen.add(id);
    candidates.push({
      id,
      label: String(row.CenterTitle || row.CenterId),
      source: "yarane-center",
      accountOwnerType,
      nationalId,
      legalId,
      shebaId: sheba,
    });
  }
  return candidates;
}

async function resolveSupplyForTxn(
  trId: number,
  hint?: number,
): Promise<number | undefined> {
  if (hint && hint > 0) return hint;
  const pool = await getReadPool();
  const req = pool.request();
  req.timeout = 30_000;
  req.input("id", sql.Int, trId);
  try {
    const rs = await req.query(`
      SELECT TOP 1 sid FROM (
        SELECT MakeOverSupplyLocationId AS sid
        FROM dbo.PayedMakeOvers WITH (NOLOCK)
        WHERE TransactionId = @id AND MakeOverSupplyLocationId IS NOT NULL
        UNION ALL
        SELECT TRY_CONVERT(int, NULLIF(LTRIM(RTRIM(Key1)), N'')) AS sid
        FROM dbo.MakeOverTransactions WITH (NOLOCK)
        WHERE Id = @id
      ) x
      WHERE sid IS NOT NULL AND sid > 0
    `);
    const sid = Number(rs.recordset[0]?.sid || 0);
    if (sid > 0) return sid;
  } catch {
    /* fall through */
  }
  try {
    const draftReq = pool.request();
    draftReq.timeout = 30_000;
    draftReq.input("id", sql.Int, trId);
    const drs = await draftReq.query(`
      SELECT TOP 1 MakeOverSupplyLocationId AS sid
      FROM dbo.PayedMakeOvers_Draft WITH (NOLOCK)
      WHERE TransactionId = @id AND MakeOverSupplyLocationId IS NOT NULL
    `);
    const sid = Number(drs.recordset[0]?.sid || 0);
    return sid > 0 ? sid : undefined;
  } catch {
    return undefined;
  }
}

const CENTER_SELECT = `
  cntr.CenterId,
  LTRIM(RTRIM(cntr.CenterTitle)) AS CenterTitle,
  LTRIM(RTRIM(cntr.IBN)) AS ibn,
  LTRIM(RTRIM(cntr.Account)) AS Account,
  LTRIM(RTRIM(cntr.NationalId)) AS NationalId,
  ISNULL(cntr.IsPersonal, 0) AS IsPersonal
`;

const CENTER_HAS_ID_SHEBA = `
  cntr.NationalId IS NOT NULL
  AND LTRIM(RTRIM(cntr.NationalId)) <> N''
  AND (
    (cntr.IBN IS NOT NULL AND LTRIM(RTRIM(cntr.IBN)) <> N'' AND cntr.IBN <> N'null')
    OR (cntr.Account IS NOT NULL AND LTRIM(RTRIM(cntr.Account)) <> N'')
  )
`;

async function queryCentersForTxn(
  trId: number,
  top: number,
): Promise<Array<Record<string, unknown>>> {
  const pool = await getReadPool();
  // Try draft ∪ live first; if Draft missing, fall back to resolved single table.
  try {
    const req = pool.request();
    req.timeout = 90_000;
    req.input("id", sql.Int, trId);
    const rs = await req.query(`
      SELECT TOP (${top})
        ${CENTER_SELECT}
      FROM (
        SELECT DISTINCT CenterId
        FROM (
          SELECT CenterId FROM dbo.PayedMakeOvers_Draft WITH (NOLOCK)
          WHERE TransactionId = @id AND CenterId IS NOT NULL
          UNION
          SELECT CenterId FROM dbo.PayedMakeOvers WITH (NOLOCK)
          WHERE TransactionId = @id AND CenterId IS NOT NULL
        ) u
      ) x
      INNER JOIN dbo.Center AS cntr WITH (NOLOCK) ON cntr.CenterId = x.CenterId
      WHERE ${CENTER_HAS_ID_SHEBA}
      ORDER BY cntr.CenterId DESC
    `);
    return rs.recordset as Array<Record<string, unknown>>;
  } catch {
    const payTable = await resolveYaranePayTable(trId);
    const req = pool.request();
    req.timeout = 90_000;
    req.input("id", sql.Int, trId);
    const rs = await req.query(`
      SELECT TOP (${top})
        ${CENTER_SELECT}
      FROM (
        SELECT DISTINCT CenterId
        FROM ${payTable} WITH (NOLOCK)
        WHERE TransactionId = @id AND CenterId IS NOT NULL
      ) x
      INNER JOIN dbo.Center AS cntr WITH (NOLOCK) ON cntr.CenterId = x.CenterId
      WHERE ${CENTER_HAS_ID_SHEBA}
      ORDER BY cntr.CenterId DESC
    `);
    return rs.recordset as Array<Record<string, unknown>>;
  }
}

async function queryCentersForSupply(
  supplyId: number,
  top: number,
): Promise<Array<Record<string, unknown>>> {
  const pool = await getReadPool();
  const req = pool.request();
  req.timeout = 90_000;
  req.input("sid", sql.Int, supplyId);
  const rs = await req.query(`
    SELECT TOP (${top})
      ${CENTER_SELECT}
    FROM (
      SELECT DISTINCT TOP (800) p.CenterId
      FROM dbo.PayedMakeOvers AS p WITH (NOLOCK)
      WHERE p.MakeOverSupplyLocationId = @sid
        AND p.CenterId IS NOT NULL
      ORDER BY p.CenterId DESC
    ) x
    INNER JOIN dbo.Center AS cntr WITH (NOLOCK) ON cntr.CenterId = x.CenterId
    WHERE ${CENTER_HAS_ID_SHEBA}
    ORDER BY cntr.CenterId DESC
  `);
  return rs.recordset as Array<Record<string, unknown>>;
}

/**
 * Yarane Sayah: Center.NationalId ↔ Center.IBN/Account for centers related to a txn.
 * Reads draft ∪ live for the TrId; else same supplyLocationId history.
 */
export async function loadYaraneCenterCandidates(
  trId: number,
  limit = 40,
  supplyLocationId?: number,
): Promise<{ candidates: SayahCandidate[]; totalEligible: number }> {
  if (!Number.isFinite(trId) || trId <= 0) {
    throw new Error("trId برای تطبیق مراکز یارانه لازم است");
  }
  const top = clampLimit(limit);
  const supplyId = await resolveSupplyForTxn(trId, supplyLocationId);

  let rows = await queryCentersForTxn(trId, top);
  let source: "txn" | "supply" | "none" = rows.length ? "txn" : "none";

  if (!rows.length && supplyId && supplyId > 0) {
    rows = await queryCentersForSupply(supplyId, top);
    if (rows.length) source = "supply";
  }

  const candidates = mapYaraneCenterRows(rows);
  const totalEligible =
    source === "none" ? 0 : Math.max(rows.length, candidates.length);

  return {
    candidates,
    totalEligible,
  };
}
