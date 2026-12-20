import { getEffectiveAccess } from "@/lib/auth/access";
import { forbidden, getSessionUser, unauthorized } from "@/lib/auth/http";
import {
  countMostamariBankRows,
  iterateMostamariBankDiskette,
  mostamariBankFilename,
} from "@/lib/lab/mostamari-bank-export";
import { labExportMostamariBank } from "@/lib/lab/mostamari-writes";
import { mostamariApproveProgress } from "@/lib/lab/mostamari-writes";
import { targetAllowsWrites } from "@/lib/db/pool";
import {
  formatExportSizeFa,
  parseMostamariExportIbnScope,
} from "@/lib/lab/mostamari-export";
import { parseExportPartition, zipResponse, zipStreamFromParts } from "@/lib/lab/export-zip";

export const runtime = "nodejs";
export const maxDuration = 300;

/** Stream Armaghan-format bank diskette (dbo.Export record layout). */
export async function GET(req: Request) {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  const access = await getEffectiveAccess(user.username, user.role);

  const url = new URL(req.url);
  const trId = Number(url.searchParams.get("trId") || 0);
  const ibnScope = parseMostamariExportIbnScope(url.searchParams.get("ibn"));
  if (!Number.isFinite(trId) || trId <= 0) {
    return new Response(JSON.stringify({ ok: false, message: "trId نامعتبر" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  let written = false;
  try {
    const progress = await mostamariApproveProgress(trId);
    written = !!progress.hasLive;
  } catch {
    written = false;
  }
  if (written) {
    if (!access.canDownloadDiskette) {
      return forbidden("دانلود دیسکت برای این کاربر مجاز نیست");
    }
  } else if (!access.canDownloadDraft) {
    return forbidden(
      "دانلود پیش‌نویس برای این کاربر مجاز نیست — پس از تایید یا با دسترسی «دانلود پیش‌نویس»",
    );
  }

  const tableOpts = { preferDraft: !written };

  if (url.searchParams.get("estimate") === "1") {
    try {
      const rows = await countMostamariBankRows(trId, ibnScope, tableOpts);
      const bytes = Math.max(1, rows) * 32;
      return Response.json({
        ok: true,
        trId,
        ibnScope,
        preferDraft: tableOpts.preferDraft,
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

  const partition = parseExportPartition(url.searchParams);
  if (partition.bundle) {
    if (
      partition.partSize <= 0 ||
      partition.partSize > 5_000_000 ||
      (partition.parts !== null &&
        (partition.parts < 1 || partition.parts > 0xffff))
    ) {
      return Response.json(
        { ok: false, message: "تنظیمات پارتیشن‌بندی نامعتبر است" },
        { status: 400 },
      );
    }
    const rows = await countMostamariBankRows(trId, ibnScope, tableOpts);
    const parts = Math.max(1, Math.ceil(Math.max(rows, 1) / partition.partSize));
    const zipName = `mostamari-bank-${trId}-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}.zip`;
    const encoder = new TextEncoder();
    return zipResponse(
      zipStreamFromParts(parts, (part) => ({
        name: mostamariBankFilename(trId, ibnScope, { part, parts }),
        bytes: (async function* () {
          for await (const chunk of iterateMostamariBankDiskette(
            trId,
            ibnScope,
            tableOpts,
            {
              offset: (part - 1) * partition.partSize,
              limit: partition.partSize,
            },
          )) {
            yield encoder.encode(chunk);
          }
        })(),
      })),
      zipName,
    );
  }

  const part = Math.max(0, Math.floor(Number(url.searchParams.get("part") || 0)));
  const windowed = partition.partSize > 0 && part >= 1;
  const filename = mostamariBankFilename(
    trId,
    ibnScope,
    windowed ? { part, parts: partition.parts || part } : undefined,
  );
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for await (const chunk of iterateMostamariBankDiskette(
          trId,
          ibnScope,
          tableOpts,
          windowed
            ? {
                offset: (part - 1) * partition.partSize,
                limit: partition.partSize,
              }
            : null,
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
      "X-PayDisk-Bank-Format": "armaghan-dbo-Export",
      "X-PayDisk-Pay-Source": tableOpts.preferDraft ? "draft" : "live",
    },
  });
}

/**
 * Write bank diskette to Armaghan Diskette share + set FileName
 * (UNC first, then EXEC dbo.Export). Lab / writable DB only.
 */
export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  const access = await getEffectiveAccess(user.username, user.role);
  if (!access.canDownloadDiskette) {
    return forbidden("دانلود دیسکت برای این کاربر مجاز نیست");
  }

  if (!targetAllowsWrites()) {
    return Response.json(
      {
        ok: false,
        message:
          "نوشتن دیسکت بانک روی هدف فعلی مجاز نیست — lab یا تولید با دسترسی نوشتن",
      },
      { status: 403 },
    );
  }

  let body: { trId?: number; fileName?: string } = {};
  try {
    body = await req.json();
  } catch {
    /* empty */
  }
  const trId = Number(body.trId || 0);
  if (!Number.isFinite(trId) || trId <= 0) {
    return Response.json({ ok: false, message: "trId نامعتبر" }, { status: 400 });
  }

  try {
    const result = await labExportMostamariBank(trId, body.fileName);
    return Response.json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return Response.json({ ok: false, message: msg }, { status: 500 });
  }
}
