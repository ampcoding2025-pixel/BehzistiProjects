import { NextResponse } from "next/server";
import { getSessionUser, unauthorized } from "@/lib/auth/http";
import { ensureActiveTarget, getActiveDbLabel } from "@/lib/db/pool";
import {
  loadMostamariIbnCandidates,
  loadMostamariPayCandidates,
  loadYaraneCenterCandidates,
  parseSayahNidMode,
} from "@/lib/sayah/candidates";
import {
  customerHasShebaId,
  customerHasShebaIdBatch,
  getSayahMode,
  isSayahTatbighConfigured,
  normalizeNationalId,
  normalizeShebaId,
  sayahTransportStatus,
  type SayahAccountOwnerType,
  type SayahMatchRequest,
  type SayahMode,
} from "@/lib/sayah/tatbigh";

export async function GET() {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  return NextResponse.json({
    ok: true,
    ...sayahTransportStatus(),
    configured: isSayahTatbighConfigured(),
    dbLabel: getActiveDbLabel(),
  });
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return unauthorized();

  if (!isSayahTatbighConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        message:
          "سرویس سیاح پیکربندی نشده — PAYDISK_SAYAH_* را در env تنظیم کنید",
      },
      { status: 503 },
    );
  }

  await ensureActiveTarget();
  const body = (await req.json().catch(() => null)) as {
    action?: string;
    /** mostamari-ibn | mostamari-pay | yarane-center | single */
    scope?: string;
    trId?: number;
    supplyLocationId?: number;
    limit?: number;
    delayMs?: number;
    concurrency?: number;
    nationalId?: string;
    shebaId?: string;
    legalId?: string;
    accountOwnerType?: string;
    /** auto | rest | soap — override PAYDISK_SAYAH_MODE for this call */
    mode?: string;
    /** owner = صاحب حساب↔شبا | madadjo = مددجو↔شبا */
    nidMode?: string;
  } | null;

  const action = String(body?.action || "batch").toLowerCase();
  const limit = Math.min(100, Math.max(1, Number(body?.limit) || 10));
  const nidMode = parseSayahNidMode(body?.nidMode);
  const delayMs = Math.min(2000, Math.max(0, Number(body?.delayMs) || 40));
  const concurrency = Math.min(
    8,
    Math.max(1, Number(body?.concurrency) || 4),
  );
  const modeRaw = String(body?.mode || getSayahMode()).toLowerCase();
  const mode: SayahMode =
    modeRaw === "rest" || modeRaw === "soap" || modeRaw === "auto"
      ? modeRaw
      : "auto";

  try {
    if (action === "single" || body?.scope === "single") {
      const accountOwnerType = (String(
        body?.accountOwnerType || "1",
      ) || "1") as SayahAccountOwnerType;
      const reqBody: SayahMatchRequest = {
        accountOwnerType,
        nationalId: String(body?.nationalId || ""),
        legalId: String(body?.legalId || "0"),
        shebaId: String(body?.shebaId || ""),
      };
      if (
        accountOwnerType === "1" &&
        !normalizeNationalId(reqBody.nationalId)
      ) {
        return NextResponse.json(
          { ok: false, message: "کد ملی نامعتبر (۱۰ رقم)" },
          { status: 400 },
        );
      }
      if (!normalizeShebaId(reqBody.shebaId)) {
        return NextResponse.json(
          { ok: false, message: "شبا نامعتبر (IR + ۲۴ رقم)" },
          { status: 400 },
        );
      }
      const result = await customerHasShebaId(reqBody, { mode });
      return NextResponse.json({
        ok: result.ok,
        matched: result.matched,
        mode,
        transport: result.transport,
        tried: result.tried,
        result,
        dbLabel: getActiveDbLabel(),
      });
    }

    const scope = String(body?.scope || "mostamari-ibn").toLowerCase();
    let loaded: Awaited<ReturnType<typeof loadMostamariIbnCandidates>>;

    if (scope === "mostamari-pay") {
      const trId = Number(body?.trId || 0);
      if (!trId) {
        return NextResponse.json(
          { ok: false, message: "trId برای mostamari-pay لازم است" },
          { status: 400 },
        );
      }
      loaded = await loadMostamariPayCandidates(trId, limit, nidMode);
    } else if (scope === "yarane-center") {
      const trId = Number(body?.trId || 0);
      if (!trId) {
        return NextResponse.json(
          { ok: false, message: "trId برای yarane-center لازم است" },
          { status: 400 },
        );
      }
      const supplyLocationId = Number(body?.supplyLocationId || 0) || undefined;
      loaded = await loadYaraneCenterCandidates(trId, limit, supplyLocationId);
    } else {
      loaded = await loadMostamariIbnCandidates(limit);
    }

    if (loaded.candidates.length === 0) {
      // Empty Yarane scope must block approve; Mostamari ibn sampling can stay soft.
      const gateOk = scope !== "yarane-center" && scope !== "mostamari-pay";
      return NextResponse.json({
        ok: true,
        scope,
        checked: 0,
        matchCount: 0,
        mismatchCount: 0,
        errorCount: 0,
        totalEligible: loaded.totalEligible,
        rows: [],
        mismatches: [],
        errors: [],
        message:
          loaded.totalEligible === 0
            ? "ردیفی با کد ملی و شبا برای تطبیق یافت نشد"
            : "نمونه قابل ارسال به سیاح نبود (فرمت شبا/کد ملی)",
        dbLabel: getActiveDbLabel(),
        gateOk,
      });
    }

    const batch = await customerHasShebaIdBatch(loaded.candidates, {
      limit,
      delayMs,
      concurrency,
      timeoutMs: 20_000,
      mode,
    });

    const gateOk = batch.mismatchCount === 0 && batch.errorCount === 0;
    const via =
      batch.transports.length > 0
        ? ` · ${batch.transports.join("+")}`
        : "";

    const sampleMismatchMsg =
      (Array.isArray(batch.mismatches) &&
        batch.mismatches[0] &&
        typeof batch.mismatches[0] === "object" &&
        (batch.mismatches[0] as { result?: { message?: string | null } }).result
          ?.message) ||
      null;
    const sampleErr =
      (Array.isArray(batch.errors) &&
        batch.errors[0] &&
        typeof batch.errors[0] === "object" &&
        (batch.errors[0] as { result?: { message?: string | null } }).result
          ?.message) ||
      null;
    const transportHint =
      sampleErr &&
      /مهلت|timeout|econnrefused|enotfound|network|tls|cert|unreachable/i.test(
        sampleErr,
      )
        ? ` — سرویس سیاح از این سرور در دسترس نیست (${sampleErr}). مسیر HTTPS به gservices.nix.gov.ir و gsbservices.iran.gov.ir را باز کنید.`
        : sampleErr
          ? ` — ${sampleErr}`
          : "";

    const nidLabel =
      scope === "mostamari-pay" && nidMode === "madadjo"
        ? "کد ملی مددجو"
        : "کد ملی صاحب حساب";

    const mismatchDetail = sampleMismatchMsg
      ? ` — پاسخ سیاح: ${sampleMismatchMsg}`
      : "";

    return NextResponse.json({
      ok: true,
      scope,
      mode,
      nidMode: scope === "mostamari-pay" ? nidMode : undefined,
      totalEligible: loaded.totalEligible,
      ...batch,
      gateOk,
      message: gateOk
        ? `تطبیق موفق (${nidLabel}↔شبا): ${batch.matchCount.toLocaleString("fa-IR")} از ${batch.checked.toLocaleString("fa-IR")}${via}`
        : batch.mismatchCount > 0
          ? `${batch.mismatchCount.toLocaleString("fa-IR")} عدم تطبیق شبا↔${nidLabel} — قبل از محاسبه رفع کنید${mismatchDetail}`
          : `${batch.errorCount.toLocaleString("fa-IR")} خطا از سرویس سیاح${transportHint}`,
      dbLabel: getActiveDbLabel(),
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, message: err instanceof Error ? err.message : String(err) },
      { status: 500 },
    );
  }
}
