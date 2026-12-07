import { NextResponse } from "next/server";
import { getSessionUser, unauthorized } from "@/lib/auth/http";
import { parseSayahCsv } from "@/lib/sayah/csv-match";
import {
  customerHasShebaIdBatch,
  getSayahMode,
  isSayahTatbighConfigured,
  sayahTransportStatus,
  type SayahAccountOwnerType,
  type SayahMode,
} from "@/lib/sayah/tatbigh";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  return NextResponse.json({
    ok: true,
    ...sayahTransportStatus(),
    configured: isSayahTatbighConfigured(),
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

  const body = (await req.json().catch(() => null)) as {
    csvText?: string;
    accountOwnerType?: string;
    limit?: number;
    delayMs?: number;
    concurrency?: number;
    mode?: string;
    /** parse-only — do not call Sayah */
    dryRun?: boolean;
  } | null;

  const csvText = String(body?.csvText || "");
  if (!csvText.trim()) {
    return NextResponse.json(
      { ok: false, message: "متن CSV خالی است" },
      { status: 400 },
    );
  }

  const ownerRaw = String(body?.accountOwnerType || "1");
  const defaultOwnerType = (
    ["1", "2", "3", "4"].includes(ownerRaw) ? ownerRaw : "1"
  ) as SayahAccountOwnerType;

  const maxRows = Math.min(300, Math.max(1, Number(body?.limit) || 200));
  const parsed = parseSayahCsv(csvText, {
    defaultOwnerType,
    maxRows,
  });

  if (parsed.rows.length === 0) {
    return NextResponse.json({
      ok: false,
      message:
        parsed.issues[0]?.message ||
        "ردیفی با کد ملی و شبا معتبر در فایل نیست",
      parse: {
        headers: parsed.headers,
        nidColumn: parsed.nidColumn,
        shebaColumn: parsed.shebaColumn,
        totalDataLines: parsed.totalDataLines,
        validRows: 0,
        issues: parsed.issues.slice(0, 40),
      },
    });
  }

  if (body?.dryRun) {
    return NextResponse.json({
      ok: true,
      dryRun: true,
      parse: {
        headers: parsed.headers,
        nidColumn: parsed.nidColumn,
        shebaColumn: parsed.shebaColumn,
        totalDataLines: parsed.totalDataLines,
        validRows: parsed.rows.length,
        issues: parsed.issues.slice(0, 40),
      },
      preview: parsed.rows.slice(0, 15).map((r) => ({
        line: r.line,
        nationalId: r.nationalId,
        shebaId: r.shebaId,
        accountOwnerType: r.accountOwnerType,
      })),
    });
  }

  const modeRaw = String(body?.mode || getSayahMode()).toLowerCase();
  const mode: SayahMode =
    modeRaw === "rest" || modeRaw === "soap" || modeRaw === "auto"
      ? modeRaw
      : "auto";
  const delayMs = Math.min(2000, Math.max(0, Number(body?.delayMs) || 40));
  const concurrency = Math.min(
    8,
    Math.max(1, Number(body?.concurrency) || 4),
  );

  try {
    const batch = await customerHasShebaIdBatch(parsed.rows, {
      limit: parsed.rows.length,
      delayMs,
      concurrency,
      timeoutMs: 20_000,
      mode,
    });

    const mismatchRows = batch.mismatches.map((m) => {
      const src = parsed.rows.find(
        (r) => r.nationalId === m.nationalId && r.shebaId === m.shebaId,
      );
      return {
        line: src?.line ?? null,
        nationalId: m.nationalId,
        shebaId: m.shebaId,
        message: m.result.message || "عدم تطبیق",
        matched: m.result.matched,
        transport: m.result.transport || null,
      };
    });

    const errorRows = batch.errors.map((e) => {
      const src = parsed.rows.find(
        (r) => r.nationalId === e.nationalId && r.shebaId === e.shebaId,
      );
      return {
        line: src?.line ?? null,
        nationalId: e.nationalId,
        shebaId: e.shebaId,
        message: e.result.message || "خطای سرویس",
        transport: e.result.transport || null,
      };
    });

    return NextResponse.json({
      ok: true,
      mode,
      checked: batch.checked,
      matchCount: batch.matchCount,
      mismatchCount: batch.mismatchCount,
      errorCount: batch.errorCount,
      transports: batch.transports,
      mismatches: mismatchRows,
      errors: errorRows,
      parse: {
        headers: parsed.headers,
        nidColumn: parsed.nidColumn,
        shebaColumn: parsed.shebaColumn,
        totalDataLines: parsed.totalDataLines,
        validRows: parsed.rows.length,
        issues: parsed.issues.slice(0, 40),
      },
      message:
        batch.mismatchCount === 0 && batch.errorCount === 0
          ? `همه ${batch.matchCount.toLocaleString("fa-IR")} ردیف با سیاح تطبیق دارند`
          : batch.mismatchCount > 0
            ? `${batch.mismatchCount.toLocaleString("fa-IR")} مغایرت شبا↔کد ملی`
            : `${batch.errorCount.toLocaleString("fa-IR")} خطا از سرویس سیاح`,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        message: err instanceof Error ? err.message : String(err),
        parse: {
          headers: parsed.headers,
          nidColumn: parsed.nidColumn,
          shebaColumn: parsed.shebaColumn,
          totalDataLines: parsed.totalDataLines,
          validRows: parsed.rows.length,
          issues: parsed.issues.slice(0, 40),
        },
      },
      { status: 500 },
    );
  }
}
