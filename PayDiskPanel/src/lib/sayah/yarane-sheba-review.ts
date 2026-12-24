/**
 * Yarane step 3: load every center, preprocess identity, then Sayah-check
 * raw and corrected values.
 */

import { getReadPool, sql } from "@/lib/db/pool";
import { resolveYaranePayTable } from "@/lib/lab/calc-draft";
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

export type YaraneReviewCenter = {
  centerId: string;
  title: string;
  isPersonal: boolean;
  nationalIdRaw: string;
  ibnRaw: string;
  accountRaw: string;
  payAccountRaw: string;
  shebaRaw: string;
  shebaSource: "IBN" | "Account" | "CenterAccount" | "";
};

export type PreprocessReportRow = {
  centerId: string;
  title: string;
  rawNid: string;
  rawSheba: string;
  correctedNid: string;
  correctedSheba: string;
  reason: string;
  solution: string;
  missingNid: boolean;
  missingSheba: boolean;
  changed: boolean;
};

export type SayahReviewRow = {
  centerId: string;
  title: string;
  rawNid: string;
  rawSheba: string;
  correctedNid: string;
  correctedSheba: string;
  downloadSheba: string;
  rawMatched: boolean | null;
  correctedMatched: boolean | null;
  resolvedByPreprocess: boolean;
  stayedMismatch: boolean;
  missingOrBroken: boolean;
  fromPreprocess: boolean;
  label: string;
  reason: string;
  solution: string;
  sayahMessage: string;
};

function standardSheba(raw: string): string {
  const cleaned = cleanShebaRaw(raw);
  if (cleaned.digits.length > 24) return "";
  const normalized = normalizeShebaId(raw);
  if (!normalized || !shebaChecksumOk(normalized)) return "";
  return normalized;
}

function pickRawSheba(row: YaraneReviewCenter): {
  raw: string;
  source: YaraneReviewCenter["shebaSource"];
} {
  const acc = row.accountRaw.trim();
  if (acc && !/^null$/i.test(acc) && standardSheba(row.accountRaw)) {
    return { raw: row.accountRaw, source: "Account" };
  }
  const ibn = row.ibnRaw.trim();
  if (ibn && !/^null$/i.test(ibn) && standardSheba(row.ibnRaw)) {
    return { raw: row.ibnRaw, source: "IBN" };
  }
  if (acc && !/^null$/i.test(acc)) return { raw: row.accountRaw, source: "Account" };
  if (ibn && !/^null$/i.test(ibn)) return { raw: row.ibnRaw, source: "IBN" };
  const pay = row.payAccountRaw.trim();
  if (pay && !/^null$/i.test(pay)) {
    return { raw: row.payAccountRaw, source: "CenterAccount" };
  }
  return { raw: "", source: "" };
}

function mapCenter(row: Record<string, unknown>): YaraneReviewCenter {
  const base: YaraneReviewCenter = {
    centerId: String(row.CenterId ?? ""),
    title: String(row.CenterTitle ?? "").trim(),
    isPersonal: Number(row.IsPersonal) === 1,
    nationalIdRaw: row.NationalId == null ? "" : String(row.NationalId),
    ibnRaw: row.IBN == null ? "" : String(row.IBN),
    accountRaw: row.Account == null ? "" : String(row.Account),
    payAccountRaw: row.PayAccount == null ? "" : String(row.PayAccount),
    shebaRaw: "",
    shebaSource: "",
  };
  const picked = pickRawSheba(base);
  base.shebaRaw = picked.raw;
  base.shebaSource = picked.source;
  return base;
}

export async function loadYaraneReviewCenters(
  trId: number,
): Promise<YaraneReviewCenter[]> {
  const pool = await getReadPool();
  const payTable = await resolveYaranePayTable(trId);
  const req = pool.request();
  req.timeout = 60_000;
  req.input("id", sql.Int, trId);
  const query = (table: string) => `
    SELECT
      cntr.CenterId,
      LTRIM(RTRIM(cntr.CenterTitle)) AS CenterTitle,
      cntr.NationalId,
      ISNULL(cntr.IsPersonal, 0) AS IsPersonal,
      cntr.IBN,
      cntr.Account,
      MAX(p.CenterAccount) AS PayAccount
    FROM ${table} p WITH (NOLOCK)
    INNER JOIN dbo.Center cntr WITH (NOLOCK) ON cntr.CenterId = p.CenterId
    WHERE p.TransactionId = @id AND p.CenterId IS NOT NULL
    GROUP BY
      cntr.CenterId, cntr.CenterTitle, cntr.NationalId, cntr.IsPersonal,
      cntr.IBN, cntr.Account
    ORDER BY cntr.CenterId
  `;
  try {
    const rs = await req.query(`
      SELECT
        cntr.CenterId,
        LTRIM(RTRIM(cntr.CenterTitle)) AS CenterTitle,
        cntr.NationalId,
        ISNULL(cntr.IsPersonal, 0) AS IsPersonal,
        cntr.IBN,
        cntr.Account,
        MAX(p.CenterAccount) AS PayAccount
      FROM (
        SELECT CenterId, CenterAccount
        FROM dbo.PayedMakeOvers_Draft WITH (NOLOCK)
        WHERE TransactionId = @id AND CenterId IS NOT NULL
        UNION ALL
        SELECT CenterId, CenterAccount
        FROM dbo.PayedMakeOvers WITH (NOLOCK)
        WHERE TransactionId = @id AND CenterId IS NOT NULL
      ) p
      INNER JOIN dbo.Center cntr WITH (NOLOCK) ON cntr.CenterId = p.CenterId
      GROUP BY
        cntr.CenterId, cntr.CenterTitle, cntr.NationalId, cntr.IsPersonal,
        cntr.IBN, cntr.Account
      ORDER BY cntr.CenterId
    `);
    if (rs.recordset.length) {
      return (rs.recordset as Record<string, unknown>[]).map(mapCenter);
    }
  } catch {
    /* Draft table may be absent on this target. */
  }
  const fallback = pool.request();
  fallback.timeout = 60_000;
  fallback.input("id", sql.Int, trId);
  const rs = await fallback.query(query(payTable));
  return (rs.recordset as Record<string, unknown>[]).map(mapCenter);
}

export function preprocessSolution(row: {
  rawNid: string;
  rawSheba: string;
  correctedNid: string;
  correctedSheba: string;
  reason: string;
  missingNid: boolean;
  missingSheba: boolean;
}): string {
  const fixes: string[] = [];
  if (row.correctedNid && row.correctedNid !== row.rawNid.trim()) {
    fixes.push(`شناسه اصلاح‌شده ${row.correctedNid} در دانلود استفاده شود`);
  }
  if (row.correctedSheba && row.correctedSheba !== row.rawSheba.trim()) {
    fixes.push(`شبا اصلاح‌شده ${row.correctedSheba} در دانلود استفاده شود`);
  }
  if (fixes.length) return fixes.join("؛ ");
  if (
    row.correctedSheba &&
    /^IR\d{24}$/.test(row.correctedSheba) &&
    (row.reason.includes("دانلود") || row.reason.includes("CenterAccount") || row.reason.includes("شبا"))
  ) {
    return `شبا ${row.correctedSheba} در دانلود استفاده شود`;
  }
  if (row.correctedNid && !row.missingNid) {
    return `شناسه ${row.correctedNid} در دانلود استفاده شود`;
  }
  return `راه‌حل پیدا نشد: ${row.reason}`;
}

function fieldFix(center: YaraneReviewCenter, shebaRaw: string) {
  return preprocessCenterIdentity({
    nationalIdRaw: center.nationalIdRaw,
    shebaRaw,
    isPersonal: center.isPersonal,
  });
}

function usableSheba(fix: CenterIdentityFix): string {
  return fix.readyForSayah ? fix.correctedSheba : "";
}

export function buildPreprocessReport(
  centers: YaraneReviewCenter[],
): PreprocessReportRow[] {
  const rows: PreprocessReportRow[] = [];
  for (const center of centers) {
    const fix = fieldFix(center, center.shebaRaw);
    const ibn = fieldFix(center, center.ibnRaw);
    const account = fieldFix(center, center.accountRaw);
    const pay = fieldFix(center, center.payAccountRaw);
    const reasons = fix.issues.map((item) => item.label);
    let correctedSheba = fix.correctedSheba;

    if (!usableSheba(fix)) {
      const alternate = (
        [
          ["Account", account],
          ["IBN", ibn],
          ["CenterAccount", pay],
        ] as const
      ).find(([, item]) => usableSheba(item));
      if (alternate) {
        correctedSheba = usableSheba(alternate[1]);
        reasons.push(`شبا انتخاب‌شده معتبر نیست؛ شبا ${alternate[0]} معتبر است`);
      }
    }

    const payRaw = center.payAccountRaw.trim();
    if (payRaw && !/^null$/i.test(payRaw)) {
      for (const issue of pay.issues) {
        if (issue.code === "missing-sheba") continue;
        reasons.push(`CenterAccount: ${issue.label}`);
      }
      const payUsable = usableSheba(pay);
      const preferredUsable = usableSheba(fix) || correctedSheba;
      if (!payUsable && preferredUsable && /^IR\d{24}$/.test(preferredUsable)) {
        correctedSheba = preferredUsable;
        reasons.push("شبای ردیف پرداخت معتبر نیست؛ شبای معتبر مرکز برای دانلود استفاده می‌شود");
      } else if (
        pay.correctedSheba &&
        preferredUsable &&
        pay.correctedSheba === preferredUsable &&
        payRaw !== pay.correctedSheba
      ) {
        correctedSheba = preferredUsable;
      } else if (payUsable && preferredUsable && payUsable !== preferredUsable && !usableSheba(fix)) {
        correctedSheba = preferredUsable || payUsable;
      }
    }

    const unique = [...new Set(reasons.filter(Boolean))];
    if (!unique.length) continue;
    rows.push({
      centerId: center.centerId,
      title: center.title,
      rawNid: fix.rawNid,
      rawSheba: fix.rawSheba,
      correctedNid: fix.correctedNid,
      correctedSheba,
      reason: unique.join("؛ "),
      solution: preprocessSolution({
        rawNid: fix.rawNid,
        rawSheba: fix.rawSheba,
        correctedNid: fix.correctedNid,
        correctedSheba,
        reason: unique.join("؛ "),
        missingNid: fix.missingNid,
        missingSheba: fix.missingSheba && !correctedSheba,
      }),
      missingNid: fix.missingNid,
      missingSheba: fix.missingSheba && !correctedSheba,
      changed:
        fix.correctedNid !== fix.rawNid.trim() ||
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
  if (result.matched === false && !parts.length) {
    parts.push("ReturnValue=false");
  }
  return parts.join(" · ");
}

async function askSayah(fix: CenterIdentityFix, sheba: string) {
  return customerHasShebaId(
    {
      accountOwnerType: fix.accountOwnerType,
      nationalId: fix.sayahNationalId,
      legalId: fix.sayahLegalId,
      shebaId: sheba,
    },
    { timeoutMs: 12_000, mode: "rest" },
  );
}

function rawFix(center: YaraneReviewCenter): CenterIdentityFix {
  return preprocessCenterIdentity({
    nationalIdRaw: center.nationalIdRaw,
    shebaRaw: center.shebaRaw,
    isPersonal: center.isPersonal,
  });
}

/** Raw call uses the stored text. Sayah itself rejects a broken format. */
async function askRaw(center: YaraneReviewCenter, fix: CenterIdentityFix) {
  const nid = fix.rawNid.replace(/\D/g, "");
  const sheba = fix.rawSheba.trim();
  if (!nid || !sheba) return null;
  const legal = !center.isPersonal || nid.length >= 11;
  return customerHasShebaId(
    {
      accountOwnerType: legal ? "2" : "1",
      nationalId: legal ? "0" : nid,
      legalId: legal ? nid : "0",
      shebaId: sheba,
    },
    { timeoutMs: 12_000, mode: "rest" },
  );
}

type ShebaCandidate = {
  source: "IBN" | "Account" | "CenterAccount";
  sheba: string;
};

function shebaCandidates(center: YaraneReviewCenter): ShebaCandidate[] {
  const out: ShebaCandidate[] = [];
  const seen = new Set<string>();
  const add = (source: ShebaCandidate["source"], raw: string) => {
    const fix = preprocessCenterIdentity({
      nationalIdRaw: center.nationalIdRaw,
      shebaRaw: raw,
      isPersonal: center.isPersonal,
    });
    if (!sendableForSayah(fix) || !fix.correctedSheba || seen.has(fix.correctedSheba)) return;
    seen.add(fix.correctedSheba);
    out.push({ source, sheba: fix.correctedSheba });
  };
  add("IBN", center.ibnRaw);
  add("Account", center.accountRaw);
  add("CenterAccount", center.payAccountRaw);
  return out;
}

const SAYAH_REVIEW_CONCURRENCY = 4;

async function mapPool<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  async function worker() {
    for (;;) {
      const i = next++;
      if (i >= items.length) return;
      out[i] = await fn(items[i]);
    }
  }
  const n = Math.min(Math.max(1, concurrency), Math.max(1, items.length));
  await Promise.all(Array.from({ length: items.length ? n : 0 }, () => worker()));
  return out;
}

function failedCenterRow(center: YaraneReviewCenter, err: unknown): SayahReviewRow {
  const fix = rawFix(center);
  const message = err instanceof Error ? err.message : String(err);
  return {
    centerId: center.centerId,
    title: center.title,
    rawNid: fix.rawNid,
    rawSheba: fix.rawSheba,
    correctedNid: fix.correctedNid,
    correctedSheba: fix.correctedSheba,
    downloadSheba: fix.correctedSheba || fix.rawSheba,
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

async function reviewOneCenter(center: YaraneReviewCenter): Promise<SayahReviewRow | null> {
    const fix = rawFix(center);
    const missingOrBroken = fix.broken || fix.issues.length > 0;
    let rawResult: SayahMatchResult | null = null;
    let correctedResult: SayahMatchResult | null = null;
    try {
      rawResult = await askRaw(center, fix);
    } catch (err) {
      rawResult = {
        ok: false,
        matched: null,
        hasError: true,
        statusCode: null,
        message: err instanceof Error ? err.message : String(err),
        errors: [],
      };
    }
    const correctedFix = preprocessCenterIdentity({
      nationalIdRaw: fix.correctedNid || center.nationalIdRaw,
      shebaRaw: fix.correctedSheba || center.shebaRaw,
      isPersonal: center.isPersonal,
    });
    const rawNidDigits = fix.rawNid.replace(/\D/g, "");
    const correctedNidDigits = correctedFix.correctedNid.replace(/\D/g, "");
    const rawShebaNorm = normalizeShebaId(fix.rawSheba) || fix.rawSheba.trim();
    const correctionDiffers =
      correctedNidDigits !== rawNidDigits ||
      correctedFix.correctedSheba !== rawShebaNorm;
    if (sendableForSayah(correctedFix)) {
      if (!correctionDiffers && rawResult && rawResult.matched != null) {
        correctedResult = rawResult;
      } else {
        try {
          correctedResult = await askSayah(correctedFix, correctedFix.correctedSheba);
        } catch (err) {
          correctedResult = {
            ok: false,
            matched: null,
            hasError: true,
            statusCode: null,
            message: err instanceof Error ? err.message : String(err),
            errors: [],
          };
        }
      }
    }

    const rawMatched = rawResult?.matched ?? null;
    let correctedMatched = correctedResult?.matched ?? null;
    let downloadSheba = correctedFix.correctedSheba || fix.correctedSheba || fix.rawSheba.trim();
    let reason = "";
    let label = "";
    let resolvedByScenario = false;
    let resolvedByOwner = false;
    let ownerNote = "";

    if (correctedMatched === true) {
      const ibnSheba = standardSheba(center.ibnRaw);
      if (ibnSheba && ibnSheba !== downloadSheba) {
        const ibnResult = await askSayah(fix, ibnSheba);
        if (ibnResult.matched === false) {
          resolvedByScenario = true;
          label = "شبا";
          reason = `شبا IBN با شناسه مرکز تطبیق ندارد؛ شبا ${center.shebaSource || "Account"} با همان شناسه تطبیق دارد`;
        }
      }
    } else if (correctedMatched !== true) {
      const tried: string[] = [];
      for (const candidate of shebaCandidates(center)) {
        if (candidate.sheba === fix.correctedSheba && correctedResult) {
          tried.push(`${candidate.source}=${correctedMatched === false ? "خیر" : "نامشخص"}`);
          continue;
        }
        const result = await askSayah(
          preprocessCenterIdentity({
            nationalIdRaw: fix.correctedNid || center.nationalIdRaw,
            shebaRaw: candidate.sheba,
            isPersonal: center.isPersonal,
          }),
          candidate.sheba,
        );
        tried.push(`${candidate.source}=${result.matched === true ? "بله" : result.matched === false ? "خیر" : "نامشخص"}`);
        if (result.matched === true) {
          downloadSheba = candidate.sheba;
          correctedMatched = true;
          resolvedByScenario = true;
          label = "شبا";
          reason = `شبا ${center.shebaSource || "انتخاب‌شده"} با شناسه مرکز تطبیق ندارد؛ شبا ${candidate.source} با همان شناسه تطبیق دارد`;
          break;
        }
      }
      if (!resolvedByScenario && tried.length) {
        reason = tried.join("، ");
      }
    }

    if (fix.missingNid || fix.missingSheba) {
      label = [fix.missingNid ? "فاقد شناسه ملی/حقوقی" : "", fix.missingSheba ? "فاقد شبا" : ""]
        .filter(Boolean)
        .join("؛ ");
      reason = label;
    } else if (resolvedByScenario) {
      // Reason already names the sheba field that matched.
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
      if (correctedResult && sendableForSayah(correctedFix)) {
        const otherLegal = correctedFix.accountOwnerType === "2";
        const nid = correctedFix.correctedNid.replace(/\D/g, "");
        const retry = await customerHasShebaId(
          {
            accountOwnerType: otherLegal ? "1" : "2",
            nationalId: otherLegal ? nid.slice(-10) : "0",
            legalId: otherLegal ? "0" : nid.padStart(11, "0"),
            shebaId: correctedFix.correctedSheba,
          },
          { timeoutMs: 12_000, mode: "rest" },
        );
        if (retry.matched === true) {
          resolvedByOwner = true;
          ownerNote = otherLegal
            ? "با نوع مالک حقیقی تطبیق دارد، ولی مرکز حقوقی ثبت شده"
            : "با نوع مالک حقوقی تطبیق دارد، ولی مرکز حقیقی ثبت شده";
        }
      }
      if (resolvedByOwner) {
        label = "نوع مالک";
        reason = ownerNote;
      } else {
        const sayahReasonText = `سیاح: ${sayahReason || "شبا به این شناسه تعلق ندارد (ReturnValue=false)"}`;
        const triedText = correctionDiffers
          ? `خام ${rawMatched === true ? "تطبیق داد" : rawMatched === false ? "تطبیق نداد" : "ارسال نشد"}؛ اصلاح‌شده ${correctedMatched === true ? "تطبیق داد" : "تطبیق نداد"}`
          : "";
        reason = [issueLabels(fix.issues), triedText, sayahReasonText].filter(Boolean).join(" · ");
        if (scenario) reason = `${reason} · شبای دیگر مرکز هم تطبیق نداد (${scenario})`;
      }
    } else if (correctedMatched == null && rawMatched !== true) {
      label = fix.issues.length ? "ورود داده" : "سیاح";
      const triedText = correctionDiffers
        ? `خام ${rawMatched === true ? "تطبیق داد" : rawMatched === false ? "تطبیق نداد" : "ارسال نشد"}؛ اصلاح‌شده ارسال نشد`
        : rawMatched == null
          ? "خام ارسال نشد"
          : "";
      reason =
        [issueLabels(fix.issues), triedText, correctedResult ? sayahText(correctedResult) : "", rawResult ? sayahText(rawResult) : ""]
          .filter(Boolean)
          .join(" · ") || "پاسخ سیاح نامشخص";
    } else {
      return null;
    }

    const stayedMismatch = !resolvedByScenario && !resolvedByOwner && correctedMatched !== true;
    if (!stayedMismatch && !resolvedByScenario && !resolvedByOwner && correctedMatched === true && rawMatched === true && !missingOrBroken) {
      return null;
    }

    const sayahMessage = correctedResult
      ? sayahText(correctedResult)
      : rawResult
        ? sayahText(rawResult)
        : "";
    const solution = stayedMismatch
      ? sayahMessage || reason || "سیاح"
      : resolvedByOwner
        ? ownerNote
        : resolvedByScenario
          ? `دانلود با شبا ${downloadSheba}`
          : correctedMatched === true && rawMatched !== true
            ? `پس از پیش‌پردازش با شناسه ${fix.correctedNid} و شبا ${downloadSheba} تطبیق داده شود`
            : reason || "سیاح";

    return {
      centerId: center.centerId,
      title: center.title,
      rawNid: fix.rawNid,
      rawSheba: fix.rawSheba,
      correctedNid: fix.correctedNid,
      correctedSheba: fix.correctedSheba,
      downloadSheba,
      rawMatched,
      correctedMatched,
      resolvedByPreprocess: correctedMatched === true && rawMatched !== true && !resolvedByScenario,
      stayedMismatch,
      missingOrBroken,
      fromPreprocess: missingOrBroken,
      label: label || "سیاح",
      reason: reason || "سیاح",
      solution,
      sayahMessage,
    };
}

export async function loadYaraneReviewCentersByIds(
  trId: number,
  centerIds: string[],
): Promise<YaraneReviewCenter[]> {
  const wanted = new Set(centerIds.map((id) => String(id).trim()).filter(Boolean));
  if (!wanted.size) return [];
  const centers = await loadYaraneReviewCenters(trId);
  return centers.filter((center) => wanted.has(center.centerId));
}

export async function reviewCenterBatch(
  centers: YaraneReviewCenter[],
): Promise<SayahReviewRow[]> {
  const rows = await mapPool(centers, SAYAH_REVIEW_CONCURRENCY, async (center) => {
    try {
      return await reviewOneCenter(center);
    } catch {
      try {
        return await reviewOneCenter(center);
      } catch (err) {
        return failedCenterRow(center, err);
      }
    }
  });
  return rows.filter((row): row is SayahReviewRow => !!row);
}

export function summarizeReview(
  centers: YaraneReviewCenter[],
  rows: SayahReviewRow[],
) {
  const missingOrBroken = centers.filter((center) => {
    const fix = rawFix(center);
    return fix.broken || fix.missingNid || fix.missingSheba || fix.issues.length > 0;
  }).length;
  const resolved = rows.filter((row) => row.resolvedByPreprocess).length;
  const accountResolved = rows.filter((row) => !row.stayedMismatch && row.label === "شبا").length;
  const stayed = rows.filter((row) => row.stayedMismatch).length;
  return {
    centerCount: centers.length,
    missingOrBroken,
    resolvedByPreprocess: resolved,
    resolvedByAccountSheba: accountResolved,
    stayedMismatch: stayed,
  };
}
