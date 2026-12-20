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

  const withDeadline = async <T,>(p: Promise<T>, ms: number, label: string) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        p,
        new Promise<T>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error(`مهلت ${label} تمام شد (${Math.round(ms / 1000)}ث)`)),
            ms,
          );
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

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
    let loaded: Awaited<ReturnType<typeof loadMostamariIbnCandidates>> & {
      source?: "txn" | "supply" | "none";
      supplyId?: number;
    };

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
      loaded = await withDeadline(
        loadYaraneCenterCandidates(trId, limit, supplyLocationId),
        30_000,
        "بارگذاری مراکز یارانه",
      );
    } else {
      loaded = await loadMostamariIbnCandidates(limit);
    }

    if (loaded.candidates.length === 0) {
      // Pre-calc Yarane with no txn/supply centers (e.g. supply #52 CBR اتباع
      // has zero MakeOver history): soft-pass so operators aren't stuck —
      // admins previously used «رد ادمین» for the same case. After calculate,
      // wizard resets the gate and a real sample is required.
      const yaraneNoSampleYet =
        scope === "yarane-center" &&
        (loaded.source === "none" || loaded.totalEligible === 0);
      const gateOk =
        yaraneNoSampleYet ||
        (scope !== "yarane-center" && scope !== "mostamari-pay");
      const supplyHint =
        loaded.supplyId != null ? ` (محل تأمین #${loaded.supplyId})` : "";
      return NextResponse.json({
        ok: true,
        scope,
        checked: 0,
        matchCount: 0,
        mismatchCount: 0,
        errorCount: 0,
        totalEligible: loaded.totalEligible,
        source: loaded.source,
        softPass: yaraneNoSampleYet,
        rows: [],
        mismatches: [],
        errors: [],
        message: yaraneNoSampleYet
          ? `مرکزی با کد ملی/شبا برای این تراکنش یا محل تأمین یافت نشد${supplyHint} — می‌توانید محاسبه را اجرا کنید و پس از آن دوباره تطبیق سیاح را بزنید`
          : loaded.totalEligible === 0
            ? "ردیفی با کد ملی و شبا برای تطبیق یافت نشد"
            : "نمونه قابل ارسال به سیاح نبود (فرمت شبا/کد ملی)",
        dbLabel: getActiveDbLabel(),
        gateOk,
      });
    }

    const batch = await withDeadline(
      customerHasShebaIdBatch(loaded.candidates, {
        limit,
        delayMs,
        concurrency,
        // Keep under client 50s abort; REST usually answers in <1s when reachable.
        timeoutMs: 12_000,
        mode,
      }),
      40_000,
      "فراخوانی سیاح",
    );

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
      scope === "yarane-center"
        ? "شناسه مرکز"
        : scope === "mostamari-pay" && nidMode === "madadjo"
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
        ? `تطبیق موفق (${nidLabel}↔${scope === "yarane-center" ? "شبا مرکز" : "شبا"}): ${batch.matchCount.toLocaleString("fa-IR")} از ${batch.checked.toLocaleString("fa-IR")}${via}`
        : batch.mismatchCount > 0
          ? `${batch.mismatchCount.toLocaleString("fa-IR")} عدم تطبیق ${scope === "yarane-center" ? "شبا مرکز" : "شبا"}↔${nidLabel} — قبل از محاسبه رفع کنید${mismatchDetail}`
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
