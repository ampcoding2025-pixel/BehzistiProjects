/**
 * Mostamari preprocess and Sayah review for every real person on a transaction.
 * Before calculate: ContinusPayment rows for the transaction supplies.
 * After calculate: every pay row of that transaction.
 */

import { getReadPool, sql } from "@/lib/db/pool";
import {
  mostamariDraftHasRows,
  mostamariLiveHasRows,
  resolveMostamariPayTable,
} from "@/lib/lab/calc-draft";
import { getMostamariTransaction } from "@/lib/lab/mostamari-writes";
import {
  mostamariSupplyIdsForType,
  parseMostamariTypeIdsFromText,
  recoverMostamariMultiTypes,
  type MostamariTypeId,
} from "@/lib/mostamari/types";
import {
  cleanShebaRaw,
  customerHasShebaId,
  normalizeShebaId,
  type SayahMatchResult,
} from "@/lib/sayah/tatbigh";
import {
  issueLabels,
  preprocessCenterIdentity,
  sendableForSayah,
  shebaChecksumOk,
  type CenterIdentityFix,
} from "@/lib/sayah/sheba-preprocess";
import {
  preprocessSolution,
  type PreprocessReportRow,
  type SayahReviewRow,
} from "@/lib/sayah/yarane-sheba-review";

export type MostamariReviewPerson = {
  personId: string;
  title: string;
  supplyId: string;
  accountNumber: string;
  ownerNidRaw: string;
  personNidRaw: string;
  calcShebaRaw: string;
  ibnShebaRaw: string;
  shebaRaw: string;
  shebaSource: "Calculate" | "IBN" | "";
};

const CACHE_MS = 10 * 60_000;
const cache = new Map<number, { at: number; people: MostamariReviewPerson[] }>();

function text(value: unknown): string {
  if (value == null) return "";
  const s = String(value).trim();
  return /^null$/i.test(s) ? "" : s;
}

function standardSheba(raw: string): string {
  const cleaned = cleanShebaRaw(raw);
  if (cleaned.digits.length > 24) return "";
  const normalized = normalizeShebaId(raw);
  if (!normalized || !shebaChecksumOk(normalized)) return "";
  return normalized;
}

function pickSheba(calcRaw: string, ibnRaw: string): {
  raw: string;
  source: MostamariReviewPerson["shebaSource"];
} {
  if (calcRaw && standardSheba(calcRaw)) return { raw: calcRaw, source: "Calculate" };
  if (ibnRaw && standardSheba(ibnRaw)) return { raw: ibnRaw, source: "IBN" };
  if (calcRaw) return { raw: calcRaw, source: "Calculate" };
  if (ibnRaw) return { raw: ibnRaw, source: "IBN" };
  return { raw: "", source: "" };
}

function mapPerson(row: Record<string, unknown>): MostamariReviewPerson {
  const calcShebaRaw = text(row.CalcSheba);
  const ibnShebaRaw = text(row.IbnSheba);
  const picked = pickSheba(calcShebaRaw, ibnShebaRaw);
  const personId = String(row.PersonId ?? "");
  const name = `${text(row.FirstName)} ${text(row.LastName)}`.trim();
  const supplyId = String(row.SupplyLocationId ?? "");
  return {
    personId,
    title: name || personId,
    supplyId,
    accountNumber: text(row.AccountNumber),
    ownerNidRaw: text(row.OwnerNid),
    personNidRaw: text(row.PersonNid),
    calcShebaRaw,
    ibnShebaRaw,
    shebaRaw: picked.raw,
    shebaSource: picked.source,
  };
}

async function supplyIdsForTxn(trId: number): Promise<number[]> {
  const txn = await getMostamariTransaction(trId, { countRows: false });
  const header = txn.header;
  const fromText = parseMostamariTypeIdsFromText(
    `${header.Title || ""} ${header.Description || ""}`,
  );
  const recovered = recoverMostamariMultiTypes({
    title: header.Title,
    description: header.Description,
    selected: fromText.length
      ? fromText
      : header.typeId
        ? [header.typeId]
        : ["mst-base"],
  });
  const types = (recovered.length ? recovered : (["mst-base"] as MostamariTypeId[])).filter(
    Boolean,
  );
  const ids = new Set<number>();
  for (const typeId of types) {
    for (const id of mostamariSupplyIdsForType(typeId)) ids.add(id);
  }
  return [...ids];
}

const PERSON_SELECT = `
  p.ID AS PersonId,
  LTRIM(RTRIM(p.NID)) AS PersonNid,
  LTRIM(RTRIM(p.FirstName)) AS FirstName,
  LTRIM(RTRIM(p.LastName)) AS LastName,
  LTRIM(RTRIM(COALESCE(
    NULLIF(LTRIM(RTRIM(cp.ReceiverNID)), N''),
    NULLIF(LTRIM(RTRIM(calc.ReceiverNID)), N''),
    NULLIF(LTRIM(RTRIM(calc.NationalCode)), N''),
    NULLIF(LTRIM(RTRIM(ibn.NID)), N''),
    NULLIF(LTRIM(RTRIM(p.NID)), N'')
  ))) AS OwnerNid,
  LTRIM(RTRIM(calc.ShebaNumber)) AS CalcSheba,
  LTRIM(RTRIM(ibn.IBN)) AS IbnSheba
`;

type ReviewCursor = { personId: number; supplyId: number };

async function queryPayPeople(
  trId: number,
  page?: { after?: ReviewCursor | null; limit?: number; ids?: string[] },
): Promise<MostamariReviewPerson[]> {
  const pool = await getReadPool();
  const payTable = await resolveMostamariPayTable(trId);
  const req = pool.request();
  req.timeout = 180_000;
  req.input("id", sql.Int, trId);
  const after = page?.after;
  const limit = page?.limit ? Math.max(1, Math.floor(page.limit)) : 0;
  if (after) {
    req.input("afterPerson", sql.BigInt, after.personId);
    req.input("afterSupply", sql.Int, after.supplyId);
  }
  if (limit) req.input("limit", sql.Int, limit);
  const idPred = page?.ids?.length
    ? `AND CAST(pay.PersonId AS nvarchar(30)) IN (${page.ids
        .map((id) => Number(id))
        .filter((id) => Number.isFinite(id) && id > 0)
        .slice(0, 200)
        .join(",") || "0"})`
    : "";
  const rs = await req.query(`
    SELECT
      pay.SupplyLocationId,
      LTRIM(RTRIM(pay.AccountNumber)) AS AccountNumber,
      ${PERSON_SELECT}
    FROM ${payTable} AS pay WITH (NOLOCK)
    INNER JOIN dbo.Person AS p WITH (NOLOCK) ON p.ID = pay.PersonId
    LEFT JOIN dbo.ContinusPayment AS cp WITH (NOLOCK)
      ON cp.PersonId = pay.PersonId
     AND cp.ContinusPaymentSupplyLocationId = pay.SupplyLocationId
    LEFT JOIN dbo.IBN_AccountNumber_Calculate AS calc WITH (NOLOCK)
      ON calc.AccountNumber COLLATE DATABASE_DEFAULT
       = pay.AccountNumber COLLATE DATABASE_DEFAULT
    LEFT JOIN dbo.IBN_AccountNumber AS ibn WITH (NOLOCK)
      ON ibn.AccountNumber COLLATE DATABASE_DEFAULT
       = pay.AccountNumber COLLATE DATABASE_DEFAULT
    WHERE pay.TransactionId = @id
      ${
        after
          ? "AND (pay.PersonId > @afterPerson OR (pay.PersonId = @afterPerson AND pay.SupplyLocationId > @afterSupply))"
          : ""
      }
      ${idPred}
    ORDER BY pay.PersonId, pay.SupplyLocationId
    ${limit ? "OFFSET 0 ROWS FETCH NEXT @limit ROWS ONLY" : ""}
  `);
  return (rs.recordset as Record<string, unknown>[]).map(mapPerson);
}

async function queryEligiblePeople(
  trId: number,
  page?: { after?: ReviewCursor | null; limit?: number; ids?: string[] },
): Promise<MostamariReviewPerson[]> {
  const supplies = await supplyIdsForTxn(trId);
  if (!supplies.length) return [];
  const pool = await getReadPool();
  const req = pool.request();
  req.timeout = 180_000;
  const after = page?.after;
  const limit = page?.limit ? Math.max(1, Math.floor(page.limit)) : 0;
  if (after) {
    req.input("afterPerson", sql.BigInt, after.personId);
    req.input("afterSupply", sql.Int, after.supplyId);
  }
  if (limit) req.input("limit", sql.Int, limit);
  const idPred = page?.ids?.length
    ? `AND CAST(cp.PersonId AS nvarchar(30)) IN (${page.ids
        .map((id) => Number(id))
        .filter((id) => Number.isFinite(id) && id > 0)
        .slice(0, 200)
        .join(",") || "0"})`
    : "";
  const rs = await req.query(`
    SELECT
      cp.PersonId,
      cp.ContinusPaymentSupplyLocationId AS SupplyLocationId,
      LTRIM(RTRIM(cp.AccountNumber)) AS AccountNumber,
      ${PERSON_SELECT}
    FROM dbo.ContinusPayment AS cp WITH (NOLOCK)
    INNER JOIN dbo.Person AS p WITH (NOLOCK) ON p.ID = cp.PersonId
    LEFT JOIN dbo.IBN_AccountNumber_Calculate AS calc WITH (NOLOCK)
      ON calc.AccountNumber COLLATE DATABASE_DEFAULT
       = cp.AccountNumber COLLATE DATABASE_DEFAULT
    LEFT JOIN dbo.IBN_AccountNumber AS ibn WITH (NOLOCK)
      ON ibn.AccountNumber COLLATE DATABASE_DEFAULT
       = cp.AccountNumber COLLATE DATABASE_DEFAULT
    WHERE cp.ContinusPaymentSupplyLocationId IN (${supplies.join(",")})
      AND ISNULL(p.IsDead, 0) = 0
      AND ISNULL(cp.Money, 0) > 0
      ${
        after
          ? "AND (cp.PersonId > @afterPerson OR (cp.PersonId = @afterPerson AND cp.ContinusPaymentSupplyLocationId > @afterSupply))"
          : ""
      }
      ${idPred}
    ORDER BY cp.PersonId, cp.ContinusPaymentSupplyLocationId
    ${limit ? "OFFSET 0 ROWS FETCH NEXT @limit ROWS ONLY" : ""}
  `);
  return (rs.recordset as Record<string, unknown>[]).map(mapPerson);
}

async function mostamariHasPayRows(trId: number): Promise<boolean> {
  return (
    (await mostamariLiveHasRows(trId).catch(() => false)) ||
    (await mostamariDraftHasRows(trId, { force: true }).catch(() => false))
  );
}

export async function countMostamariReviewPeople(trId: number): Promise<number> {
  const hasPay = await mostamariHasPayRows(trId);
  const pool = await getReadPool();
  const req = pool.request();
  req.timeout = 180_000;
  if (hasPay) {
    const payTable = await resolveMostamariPayTable(trId);
    req.input("id", sql.Int, trId);
    const rs = await req.query(`
      SELECT COUNT_BIG(*) AS n
      FROM ${payTable} AS pay WITH (NOLOCK)
      WHERE pay.TransactionId = @id
    `);
    return Number(rs.recordset[0]?.n || 0);
  }
  const supplies = await supplyIdsForTxn(trId);
  if (!supplies.length) return 0;
  const rs = await req.query(`
    SELECT COUNT_BIG(*) AS n
    FROM dbo.ContinusPayment AS cp WITH (NOLOCK)
    INNER JOIN dbo.Person AS p WITH (NOLOCK) ON p.ID = cp.PersonId
    WHERE cp.ContinusPaymentSupplyLocationId IN (${supplies.join(",")})
      AND ISNULL(p.IsDead, 0) = 0
      AND ISNULL(cp.Money, 0) > 0
  `);
  return Number(rs.recordset[0]?.n || 0);
}

export async function loadMostamariReviewPeoplePage(
  trId: number,
  opts?: { afterPersonId?: number; afterSupplyId?: number; limit?: number; ids?: string[] },
): Promise<MostamariReviewPerson[]> {
  const hasPay = await mostamariHasPayRows(trId);
  const after =
    opts?.afterPersonId && opts.afterPersonId > 0
      ? { personId: opts.afterPersonId, supplyId: opts.afterSupplyId || 0 }
      : null;
  const page = {
    after,
    limit: opts?.limit,
    ids: opts?.ids,
  };
  return hasPay ? queryPayPeople(trId, page) : queryEligiblePeople(trId, page);
}

export async function loadMostamariReviewPeople(
  trId: number,
): Promise<MostamariReviewPerson[]> {
  const hit = cache.get(trId);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.people;
  const hasPay = await mostamariHasPayRows(trId);
  const people = hasPay
    ? await queryPayPeople(trId)
    : await queryEligiblePeople(trId);
  cache.set(trId, { at: Date.now(), people });
  return people;
}

function nidForPerson(person: MostamariReviewPerson): string {
  return person.ownerNidRaw || person.personNidRaw;
}

function fieldFix(person: MostamariReviewPerson, nidRaw: string, shebaRaw: string) {
  return preprocessCenterIdentity({
    nationalIdRaw: nidRaw,
    shebaRaw,
    isPersonal: true,
  });
}

function usableSheba(fix: CenterIdentityFix): string {
  return fix.readyForSayah ? fix.correctedSheba : "";
}

export function buildMostamariPreprocessReport(
  people: MostamariReviewPerson[],
): PreprocessReportRow[] {
  const rows: PreprocessReportRow[] = [];
  for (const person of people) {
    const nidRaw = nidForPerson(person);
    const fix = fieldFix(person, nidRaw, person.shebaRaw);
    const calc = fieldFix(person, nidRaw, person.calcShebaRaw);
    const ibn = fieldFix(person, nidRaw, person.ibnShebaRaw);
    const reasons = fix.issues.map((item) => item.label);
    let correctedSheba = fix.correctedSheba;
    let correctedNid = fix.correctedNid;

    if (!person.ownerNidRaw && person.personNidRaw) {
      reasons.push("کد ملی صاحب حساب خالی است");
      const personFix = fieldFix(person, person.personNidRaw, person.shebaRaw);
      if (personFix.correctedNid) correctedNid = personFix.correctedNid;
    }

    if (!usableSheba(fix)) {
      const alternate = (
        [
          ["Calculate", calc],
          ["IBN", ibn],
        ] as const
      ).find(([, item]) => usableSheba(item));
      if (alternate) {
        correctedSheba = usableSheba(alternate[1]);
        reasons.push(`شبا انتخاب‌شده معتبر نیست؛ شبا ${alternate[0]} معتبر است`);
      }
    }

    const unique = [...new Set(reasons.filter(Boolean))];
    if (!unique.length) continue;
    const reason = unique.join("؛ ");
    rows.push({
      centerId: person.personId,
      title: person.supplyId ? `${person.title} · محل ${person.supplyId}` : person.title,
      rawNid: fix.rawNid,
      rawSheba: fix.rawSheba,
      correctedNid,
      correctedSheba,
      reason,
      solution: preprocessSolution({
        rawNid: fix.rawNid,
        rawSheba: fix.rawSheba,
        correctedNid,
        correctedSheba,
        reason,
        missingNid: fix.missingNid && !correctedNid,
        missingSheba: fix.missingSheba && !correctedSheba,
      }),
      missingNid: fix.missingNid && !correctedNid,
      missingSheba: fix.missingSheba && !correctedSheba,
      changed:
        correctedNid !== fix.rawNid.trim() ||
        correctedSheba !== fix.rawSheba.trim(),
    });
  }
  return rows;
}

function sayahText(result: SayahMatchResult): string {
  const parts: string[] = [];
  const msg = String(result.message || "").trim();
  if (msg) parts.push(msg);
  for (const err of result.errors || []) {
    const line = [err.ErrorCd, err.ErrorDsc].filter(Boolean).join(": ");
    if (line && !parts.some((part) => part.includes(line))) parts.push(line);
  }
  if (result.matched === false && !parts.length) parts.push("ReturnValue=false");
  return parts.join(" · ");
}

function failedResult(err: unknown): SayahMatchResult {
  return {
    ok: false,
    matched: null,
    hasError: true,
    statusCode: null,
    message: err instanceof Error ? err.message : String(err),
    errors: [],
  };
}

const sayahAnswerCache = new Map<string, SayahMatchResult>();

async function askSayah(nid: string, sheba: string): Promise<SayahMatchResult> {
  const key = `${nid}|${sheba}`;
  const cached = sayahAnswerCache.get(key);
  if (cached) return cached;
  const result = await customerHasShebaId(
    {
      accountOwnerType: "1",
      nationalId: nid,
      legalId: "0",
      shebaId: sheba,
    },
    { timeoutMs: 12_000, mode: "rest" },
  );
  if (result.matched != null) {
    if (sayahAnswerCache.size > 40_000) sayahAnswerCache.clear();
    sayahAnswerCache.set(key, result);
  }
  return result;
}

async function askRaw(nidRaw: string, shebaRaw: string): Promise<SayahMatchResult | null> {
  const nid = nidRaw.replace(/\D/g, "");
  const sheba = shebaRaw.trim();
  if (!nid || !sheba) return null;
  try {
    return await askSayah(nid, sheba);
  } catch (err) {
    return failedResult(err);
  }
}

async function reviewOne(person: MostamariReviewPerson): Promise<SayahReviewRow | null> {
  const nidRaw = nidForPerson(person);
  const fix = fieldFix(person, nidRaw, person.shebaRaw);
  const missingOrBroken = fix.broken || fix.issues.length > 0;
  const rawResult = await askRaw(nidRaw, person.shebaRaw);
  let correctedResult: SayahMatchResult | null = null;
  const rawNidDigits = nidRaw.replace(/\D/g, "");
  const correctedNidDigits = fix.correctedNid.replace(/\D/g, "");
  const correctionDiffers =
    correctedNidDigits !== rawNidDigits ||
    fix.correctedSheba !== (normalizeShebaId(person.shebaRaw) || person.shebaRaw.trim());
  if (sendableForSayah(fix)) {
    if (!correctionDiffers && rawResult && rawResult.matched != null) {
      correctedResult = rawResult;
    } else {
      try {
        correctedResult = await askSayah(fix.correctedNid, fix.correctedSheba);
      } catch (err) {
        correctedResult = failedResult(err);
      }
    }
  }

  const rawMatched = rawResult?.matched ?? null;
  let correctedMatched = correctedResult?.matched ?? null;
  let downloadSheba = fix.correctedSheba || person.shebaRaw.trim();
  let downloadNid = fix.correctedNid || nidRaw;
  let reason = "";
  let label = "";
  let resolvedByScenario = false;

  if (correctedMatched !== true) {
    const alternates: Array<{ source: string; sheba: string }> = [];
    const calc = standardSheba(person.calcShebaRaw);
    const ibn = standardSheba(person.ibnShebaRaw);
    if (calc && calc !== fix.correctedSheba) alternates.push({ source: "Calculate", sheba: calc });
    if (ibn && ibn !== fix.correctedSheba && ibn !== calc) {
      alternates.push({ source: "IBN", sheba: ibn });
    }
    const tried: string[] = [];
    for (const candidate of alternates) {
      const nid = fix.correctedNid || fix.rawNid.replace(/\D/g, "");
      if (nid.replace(/\D/g, "").length !== 10) break;
      try {
        const result = await askSayah(nid.padStart(10, "0").slice(-10), candidate.sheba);
        tried.push(
          `${candidate.source}=${result.matched === true ? "بله" : result.matched === false ? "خیر" : "نامشخص"}`,
        );
        if (result.matched === true) {
          downloadSheba = candidate.sheba;
          correctedMatched = true;
          resolvedByScenario = true;
          label = "شبا";
          reason = `شبا ${person.shebaSource || "انتخاب‌شده"} تطبیق ندارد؛ شبا ${candidate.source} با همان کد ملی تطبیق دارد`;
          break;
        }
      } catch (err) {
        tried.push(`${candidate.source}=${err instanceof Error ? err.message : "خطا"}`);
      }
    }

    if (!resolvedByScenario) {
      const personFix = fieldFix(person, person.personNidRaw, downloadSheba || person.shebaRaw);
      const ownerDigits = (fix.correctedNid || nidRaw).replace(/\D/g, "");
      const personDigits = personFix.correctedNid.replace(/\D/g, "");
      if (
        personFix.readyForSayah &&
        personDigits &&
        personDigits !== ownerDigits
      ) {
        try {
          const result = await askSayah(personFix.correctedNid, personFix.correctedSheba);
          if (result.matched === true) {
            downloadNid = personFix.correctedNid;
            downloadSheba = personFix.correctedSheba;
            correctedMatched = true;
            resolvedByScenario = true;
            label = "شناسه";
            reason = "شبا با کد ملی صاحب حساب تطبیق ندارد و با کد ملی مددجو تطبیق دارد";
          }
        } catch {
          /* Keep the owner result. */
        }
      }
    }
    if (!resolvedByScenario && tried.length) reason = tried.join("، ");
  }

  if ((fix.missingNid && !person.personNidRaw) || (fix.missingSheba && !downloadSheba)) {
    label = [
      fix.missingNid && !person.personNidRaw ? "فاقد کد ملی" : "",
      fix.missingSheba && !standardSheba(person.calcShebaRaw) && !standardSheba(person.ibnShebaRaw)
        ? "فاقد شبا"
        : "",
    ]
      .filter(Boolean)
      .join("؛ ");
    if (label) reason = label;
  } else if (resolvedByScenario) {
    // Scenario reason already set.
  } else if (correctedMatched === true && rawMatched !== true) {
    label = "رفع‌شده با پیش‌پردازش";
    reason = [
      issueLabels(fix.issues),
      correctionDiffers
        ? `خام ${rawMatched === true ? "تطبیق داد" : rawMatched === false ? "تطبیق نداد" : "ارسال نشد"}؛ اصلاح‌شده تطبیق داد`
        : "پس از اصلاح ورود داده، سیاح تطبیق داد",
    ]
      .filter(Boolean)
      .join(" · ");
  } else if (correctedMatched === false) {
    label = "سیاح";
    const sayahReason = correctedResult ? sayahText(correctedResult) : "";
    const scenario = reason;
    const triedText = correctionDiffers
      ? `خام ${rawMatched === true ? "تطبیق داد" : rawMatched === false ? "تطبیق نداد" : "ارسال نشد"}؛ اصلاح‌شده تطبیق نداد`
      : "";
    reason = [
      issueLabels(fix.issues),
      triedText,
      `سیاح: ${sayahReason || "شبا به این شناسه تعلق ندارد (ReturnValue=false)"}`,
    ]
      .filter(Boolean)
      .join(" · ");
    if (scenario) reason = `${reason} · سناریوهای دیگر هم تطبیق نداد (${scenario})`;
  } else if (correctedMatched == null && rawMatched !== true) {
    label = fix.issues.length ? "ورود داده" : "سیاح";
    const triedText = correctionDiffers
      ? `خام ${rawMatched === true ? "تطبیق داد" : rawMatched === false ? "تطبیق نداد" : "ارسال نشد"}؛ اصلاح‌شده ارسال نشد`
      : rawMatched == null
        ? "خام ارسال نشد"
        : "";
    reason =
      [
        issueLabels(fix.issues),
        triedText,
        correctedResult ? sayahText(correctedResult) : "",
        rawResult ? sayahText(rawResult) : "",
      ]
        .filter(Boolean)
        .join(" · ") || "پاسخ سیاح نامشخص";
  } else {
    return null;
  }

  const stayedMismatch = !resolvedByScenario && correctedMatched !== true;
  if (
    !stayedMismatch &&
    !resolvedByScenario &&
    correctedMatched === true &&
    rawMatched === true &&
    !missingOrBroken
  ) {
    return null;
  }

  const sayahMessage = correctedResult
    ? sayahText(correctedResult)
    : rawResult
      ? sayahText(rawResult)
      : "";
  const solution = stayedMismatch
    ? sayahMessage || reason || "سیاح"
    : resolvedByScenario && label === "شناسه"
      ? `دانلود با کد ملی مددجو ${downloadNid} و شبا ${downloadSheba}`
      : resolvedByScenario
        ? `دانلود با شبا ${downloadSheba}`
        : correctedMatched === true && rawMatched !== true
          ? `پس از پیش‌پردازش با کد ملی ${downloadNid} و شبا ${downloadSheba} تطبیق داده شود`
          : reason || "سیاح";

  return {
    centerId: person.personId,
    title: person.supplyId ? `${person.title} · محل ${person.supplyId}` : person.title,
    rawNid: nidRaw,
    rawSheba: person.shebaRaw,
    correctedNid: downloadNid,
    correctedSheba: fix.correctedSheba,
    downloadSheba,
    rawMatched,
    correctedMatched,
    resolvedByPreprocess:
      correctedMatched === true && rawMatched !== true && !resolvedByScenario,
    stayedMismatch,
    missingOrBroken,
    fromPreprocess: missingOrBroken,
    label: label || "سیاح",
    reason: reason || "سیاح",
    solution,
    sayahMessage,
  };
}

function failedPersonRow(person: MostamariReviewPerson, err: unknown): SayahReviewRow {
  const nidRaw = nidForPerson(person);
  const fix = fieldFix(person, nidRaw, person.shebaRaw);
  const message = err instanceof Error ? err.message : String(err);
  return {
    centerId: person.personId,
    title: person.supplyId ? `${person.title} · محل ${person.supplyId}` : person.title,
    rawNid: nidRaw,
    rawSheba: person.shebaRaw,
    correctedNid: fix.correctedNid,
    correctedSheba: fix.correctedSheba,
    downloadSheba: fix.correctedSheba || person.shebaRaw,
    rawMatched: null,
    correctedMatched: null,
    resolvedByPreprocess: false,
    stayedMismatch: true,
    missingOrBroken: fix.broken || fix.issues.length > 0,
    fromPreprocess: fix.broken || fix.issues.length > 0,
    label: "سیاح",
    reason: `پاسخ سیاح نامشخص · ${message}`,
    solution: "پس از رفع خطای سرویس، تطبیق دوباره اجرا شود",
    sayahMessage: message,
  };
}

export async function reviewMostamariBatch(
  people: MostamariReviewPerson[],
): Promise<SayahReviewRow[]> {
  const out: SayahReviewRow[] = [];
  const concurrency = 4;
  for (let i = 0; i < people.length; i += concurrency) {
    const slice = people.slice(i, i + concurrency);
    const rows = await Promise.all(
      slice.map(async (person) => {
        try {
          return await reviewOne(person);
        } catch {
          try {
            return await reviewOne(person);
          } catch (err) {
            return failedPersonRow(person, err);
          }
        }
      }),
    );
    for (const row of rows) if (row) out.push(row);
  }
  return out;
}

export function summarizeMostamariReview(
  people: MostamariReviewPerson[],
  rows: SayahReviewRow[],
) {
  const missingOrBroken = people.filter((person) => {
    const fix = fieldFix(person, nidForPerson(person), person.shebaRaw);
    return fix.broken || fix.missingNid || fix.missingSheba || fix.issues.length > 0;
  }).length;
  return {
    centerCount: people.length,
    personCount: people.length,
    missingOrBroken,
    resolvedByPreprocess: rows.filter((row) => row.resolvedByPreprocess).length,
    resolvedByAccountSheba: rows.filter((row) => !row.stayedMismatch && row.label === "شبا").length,
    stayedMismatch: rows.filter((row) => row.stayedMismatch).length,
  };
}
