import { getEffectiveAccess } from "@/lib/auth/access";
import { forbidden, getSessionUser, unauthorized } from "@/lib/auth/http";
import { ensureActiveTarget } from "@/lib/db/pool";
import {
  iterateYaranePayListExport,
  parseYaraneExportIbnScope,
  parseYaraneExportNationScope,
  yaraneExportFilename,
  yaraneExportMime,
} from "@/lib/lab/yarane-export";
import {
  YARANE_EXPORT_FORMATS,
  type YaraneExportFormat,
} from "@/lib/yarane/export-formats";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function GET(req: Request) {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  const access = await getEffectiveAccess(user.username, user.role);
  const url = new URL(req.url);
  const sourceRaw = (url.searchParams.get("source") || "live").toLowerCase();
  const fromDraft = sourceRaw === "draft";
  if (fromDraft) {
    if (!access.canDownloadDraft) {
      return forbidden(
        "شما دسترسی «دانلود پیش‌نویس» ندارید — از ادمین در تنظیمات دسترسی بخواهید.",
      );
    }
  } else if (!access.canDownloadDiskette) {
    return forbidden("دانلود دیسکت برای این کاربر مجاز نیست");
  }

  await ensureActiveTarget();

  const trId = Number(url.searchParams.get("trId") || 0);
  const formatRaw = (url.searchParams.get("format") || "csv-excel").toLowerCase();
  const format = (
    YARANE_EXPORT_FORMATS.some((f) => f.id === formatRaw)
      ? formatRaw
      : "csv-excel"
  ) as YaraneExportFormat;
  const ibnScope = parseYaraneExportIbnScope(url.searchParams.get("ibn"));
  const nationScope = parseYaraneExportNationScope(
    url.searchParams.get("nation"),
  );

  if (!Number.isFinite(trId) || trId <= 0) {
    return new Response(JSON.stringify({ ok: false, message: "trId نامعتبر" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  if (fromDraft && format === "financial-doc") {
    return new Response(
      JSON.stringify({
        ok: false,
        message: "سند مالی فقط از جدول live پس از تایید — برای پیش‌نویس CSV/TSV یا فرم بودجه بگیرید",
      }),
      { status: 400, headers: { "Content-Type": "application/json" } },
    );
  }

  const filename = yaraneExportFilename(trId, format, ibnScope, {
    draft: fromDraft,
    nationScope,
  });
  const mime = yaraneExportMime(format);

  // Real Excel workbook — binary buffer (not streamed text).
  if (format === "budget-form") {
    try {
      const { buildYaraneBudgetFormXlsx, yaraneBudgetFormFilename } =
        await import("@/lib/lab/yarane-center-report");
      const buf = await buildYaraneBudgetFormXlsx(trId);
      const xlsxName = yaraneBudgetFormFilename(trId);
      return new Response(new Uint8Array(buf), {
        status: 200,
        headers: {
          "Content-Type": mime,
          "Content-Disposition": `attachment; filename="${xlsxName}"; filename*=UTF-8''${encodeURIComponent(xlsxName)}`,
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
          "Content-Length": String(buf.length),
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return new Response(JSON.stringify({ ok: false, message: msg }), {
        status: 500,
        headers: { "Content-Type": "application/json" },
      });
    }
  }

  if (format === "financial-doc") {
    try {
      const { buildYaraneFinancialDocXlsx, yaraneFinancialDocFilename } =
        await import("@/lib/lab/yarane-financial-doc");
      const buf = await buildYaraneFinancialDocXlsx(trId, ibnScope);
      const xlsxName = yaraneFinancialDocFilename(trId, ibnScope);
      return new Response(new Uint8Array(buf), {
        status: 200,
        headers: {
          "Content-Type": mime,
          "Content-Disposition": `attachment; filename="${xlsxName}"; filename*=UTF-8''${encodeURIComponent(xlsxName)}`,
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
          "Content-Length": String(buf.length),
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return new Response(JSON.stringify({ ok: false, message: msg }), {
        status: 500,
        headers: { "Content-Type": "application/json" },
      });
    }
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for await (const chunk of iterateYaranePayListExport(
          trId,
          format,
          ibnScope,
          {
            payTable: fromDraft
              ? "dbo.PayedMakeOvers_Draft"
              : "dbo.PayedMakeOvers",
            nationScope,
          },
        )) {
          controller.enqueue(encoder.encode(chunk));
        }
        controller.close();
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        try {
          controller.enqueue(encoder.encode(`\r\n# ERROR: ${msg}\r\n`));
        } catch {
          /* ignore */
        }
        controller.error(err);
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "X-PayDisk-Format": format,
      "X-PayDisk-Mime": mime,
    },
  });
}
