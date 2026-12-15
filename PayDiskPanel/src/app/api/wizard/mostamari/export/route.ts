import { getSessionUser, unauthorized } from "@/lib/auth/http";
import {
  countMostamariExportRows,
  estimateMostamariExportBytes,
  formatExportSizeFa,
  iterateMostamariPayListExport,
  mostamariExportFilename,
  mostamariExportMime,
  parseMostamariExportIbnScope,
  parseMostamariExportNationScope,
  parseMostamariExportWindow,
  type MostamariExportFormat,
  MOSTAMARI_EXPORT_FORMATS,
} from "@/lib/lab/mostamari-export";

export const runtime = "nodejs";
/** Long exports (large PayedContinusPayment) — allow extended streaming. */
export const maxDuration = 300;

export async function GET(req: Request) {
  const user = await getSessionUser();
  if (!user) return unauthorized();

  const url = new URL(req.url);
  const trId = Number(url.searchParams.get("trId") || 0);
  const formatRaw = (url.searchParams.get("format") || "csv-excel").toLowerCase();
  const format = (
    MOSTAMARI_EXPORT_FORMATS.some((f) => f.id === formatRaw)
      ? formatRaw
      : "csv-excel"
  ) as MostamariExportFormat;
  const ibnScope = parseMostamariExportIbnScope(url.searchParams.get("ibn"));
  const nationScope = parseMostamariExportNationScope(
    url.searchParams.get("nation"),
  );
  const window = parseMostamariExportWindow(url.searchParams);

  if (!Number.isFinite(trId) || trId <= 0) {
    return new Response(JSON.stringify({ ok: false, message: "trId نامعتبر" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  // Fast size probe for the UI (no file body).
  if (url.searchParams.get("estimate") === "1") {
    try {
      const rows = await countMostamariExportRows(trId, ibnScope, nationScope);
      const bytes = estimateMostamariExportBytes(rows, format);
      return Response.json({
        ok: true,
        trId,
        format,
        ibnScope,
        nationScope,
        rows,
        estBytes: bytes,
        estSizeFa: formatExportSizeFa(bytes),
        message: `${rows.toLocaleString("fa-IR")} ردیف · حدود ${formatExportSizeFa(bytes)}`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return Response.json({ ok: false, message: msg }, { status: 500 });
    }
  }

  const filename = mostamariExportFilename(
    trId,
    format,
    ibnScope,
    nationScope,
    window,
  );
  const mime = mostamariExportMime(format);
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for await (const chunk of iterateMostamariPayListExport(
          trId,
          format,
          ibnScope,
          nationScope,
          window,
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

  // octet-stream + attachment avoids browsers/Adobe opening the stream as PDF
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
