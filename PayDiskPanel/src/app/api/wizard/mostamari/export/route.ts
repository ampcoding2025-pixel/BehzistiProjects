import { NextResponse } from "next/server";
import { getEffectiveAccess } from "@/lib/auth/access";
import {
  forbidden,
  getSessionUser,
  unauthorized,
} from "@/lib/auth/http";
import {
  buildMostamariMohebCsvForIds,
  countMostamariExportRows,
  estimateMostamariExportBytes,
  listMostamariMohebPartitionKeys,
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
import { mostamariApproveProgress } from "@/lib/lab/mostamari-writes";
import {
  buildMostamariPersonReportXlsx,
  countMostamariPersonReportRows,
  mostamariPersonReportFilename,
} from "@/lib/lab/mostamari-person-report";
import { parseExportPartition, zipResponse, zipStreamFromParts } from "@/lib/lab/export-zip";
import {
  iterateMostamariExportZip,
  mohebCsvToXlsx,
} from "@/lib/lab/mostamari-export-zip";
import {
  beginMostamariExportProgress,
  isValidMostamariExportProgressId,
  updateMostamariExportProgress,
} from "@/lib/lab/mostamari-export-progress";

export const runtime = "nodejs";
/** Long exports (large PayedContinusPayment) — allow extended streaming. */
export const maxDuration = 300;

export async function GET(req: Request) {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  const { currentStepsFor, listUserStepGrants, mergeStepRights, recordTrxStep, stepAccessDenied, stepRightDenied } = await import("@/lib/lab/trx-steps");
  const exportTrId = Number(new URL(req.url).searchParams.get("trId") || 0);
  const exportStep =
    (exportTrId > 0
      ? (await currentStepsFor("mostamari", [exportTrId]).catch(() => new Map<number, string>())).get(exportTrId)
      : "") || "moheb";
  const deniedExport = await stepAccessDenied({
    username: user.username,
    role: user.role,
    family: "mostamari",
    stepId: exportStep,
    mode: "read",
  });
  if (!deniedExport && exportTrId > 0) {
    await recordTrxStep({
      family: "mostamari",
      transactionId: exportTrId,
      stepId: exportStep,
      kind: "read",
      actionName: "export",
      actor: user.username,
    });
  }
  if (deniedExport) {
    return NextResponse.json({ ok: false, message: deniedExport }, { status: 403 });
  }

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
  if (format === "moheb-xlsx" || format === "moheb-csv") {
    const { loadMohebPartSize } = await import("@/lib/lab/moheb-part-size");
    url.searchParams.set("partSize", String(await loadMohebPartSize()));
  }
  const window = parseMostamariExportWindow(url.searchParams);

  if (!Number.isFinite(trId) || trId <= 0) {
    return new Response(JSON.stringify({ ok: false, message: "trId نامعتبر" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const progressId =
    url.searchParams.get("bundle") === "zip"
      ? url.searchParams.get("progressId") || null
      : null;
  if (progressId && !isValidMostamariExportProgressId(progressId)) {
    return Response.json(
      { ok: false, message: "شناسه پیگیری دانلود نامعتبر است" },
      { status: 400 },
    );
  }
  if (progressId) {
    beginMostamariExportProgress(progressId, user.username, trId);
  }

  const access = mergeStepRights(
    await getEffectiveAccess(user.username, user.role),
    user.role === "admin" ? [] : await listUserStepGrants(user.username).catch(() => []),
    "mostamari",
  );

  // Written to the main table → download that table. Otherwise the draft table.
  let written = false;
  try {
    const progress = await mostamariApproveProgress(trId);
    written = !!progress.hasLive;
  } catch {
    written = false;
  }
  if (written) {
    if (!access.canDownloadDiskette) {
      updateMostamariExportProgress(progressId, { status: "failed" });
      return forbidden("دانلود دیسکت برای این کاربر مجاز نیست");
    }
    const deniedDiskRight = await stepRightDenied({
      username: user.username,
      role: user.role,
      family: "mostamari",
      stepId: exportStep,
      right: "canDownloadDiskette",
    });
    if (deniedDiskRight) {
      updateMostamariExportProgress(progressId, { status: "failed" });
      return forbidden(deniedDiskRight);
    }
  } else if (!access.canDownloadDraft) {
    updateMostamariExportProgress(progressId, { status: "failed" });
    return forbidden(
      "دانلود پیش‌نویس برای این کاربر مجاز نیست — پس از تایید یا با دسترسی «دانلود پیش‌نویس»",
    );
  } else {
    const deniedDraftRight = await stepRightDenied({
      username: user.username,
      role: user.role,
      family: "mostamari",
      stepId: exportStep,
      right: "canDownloadDraft",
    });
    if (deniedDraftRight) {
      updateMostamariExportProgress(progressId, { status: "failed" });
      return forbidden(deniedDraftRight);
    }
  }

  const tableOpts = { preferDraft: !written };

  const retryParts = String(url.searchParams.get("retryParts") || "")
    .split(",")
    .map((item) => Math.floor(Number(item)))
    .filter((item) => item >= 1);
  if (retryParts.length) {
    try {
      const {
        loadDiskettePartitionKeys,
        markMohebPartsRedownloaded,
        slicePartitionKeys,
      } = await import("@/lib/lab/diskette-partition");
      const stored = await loadDiskettePartitionKeys("mostamari", trId);
      if (!stored?.keys.length) {
        return Response.json(
          { ok: false, message: "اندازه پارتیشن این دانلود ثبت نشده است" },
          { status: 400 },
        );
      }
      const current = await listMostamariMohebPartitionKeys(
        trId,
        ibnScope,
        nationScope,
        tableOpts,
      );
      const alive = new Set(current.map((row) => row.key));
      const retryKeys: Record<string, Array<{ key: string; sheba: string }>> = {};
      const parts = [...new Set(retryParts)].sort((a, b) => a - b);
      return zipResponse(
        zipStreamFromParts(parts.length, async (index) => {
          const part = parts[index - 1]!;
          const kept = slicePartitionKeys(stored.keys, stored.partSize, part).filter((row) =>
            alive.has(row.key),
          );
          retryKeys[String(part)] = kept;
          const csv = await buildMostamariMohebCsvForIds(
            trId,
            kept.map((row) => row.key),
            ibnScope,
            nationScope,
            tableOpts,
          );
          if (index === parts.length) {
            await markMohebPartsRedownloaded("mostamari", trId, retryKeys);
          }
          return {
            name: mostamariExportFilename(trId, "moheb-xlsx", ibnScope, nationScope, {
              offset: (part - 1) * stored.partSize,
              limit: stored.partSize,
              part,
              parts: stored.partCount,
            }),
            bytes: [mohebCsvToXlsx(csv)],
          };
        }),
        `mostamari-moheb-${trId}-retry.zip`,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return Response.json({ ok: false, message: msg }, { status: 500 });
    }
  }

  if (
    (format === "moheb-xlsx" || format === "moheb-csv") &&
    url.searchParams.get("estimate") !== "1"
  ) {
    const partSize = Number(url.searchParams.get("partSize") || 0);
    if (partSize > 0) {
      const { recordDiskettePartition } = await import("@/lib/lab/diskette-partition");
      await recordDiskettePartition({
        family: "mostamari",
        trId,
        partSize,
        format,
        ibnScope,
        nationScope,
        draft: !written,
      });
    }
  }

  if (format === "person-report") {
    try {
      if (url.searchParams.get("estimate") === "1") {
        const rows = await countMostamariPersonReportRows(trId, {
          preferDraft: tableOpts.preferDraft,
        });
        const bytes = Math.max(4096, rows * 120);
        return Response.json({
          ok: true,
          trId,
          format,
          preferDraft: tableOpts.preferDraft,
          rows,
          estBytes: bytes,
          estSizeFa: formatExportSizeFa(bytes),
          message: `${rows.toLocaleString("fa-IR")} ردیف · فرم گزارش اکسل`,
        });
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
        const rows = await countMostamariPersonReportRows(trId, {
          preferDraft: tableOpts.preferDraft,
        });
        const parts = Math.max(1, Math.ceil(Math.max(rows, 1) / partition.partSize));
        const zipName = `mostamari-person-report-${trId}-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}.zip`;
        return zipResponse(
          zipStreamFromParts(parts, async (part) => {
            const buf = await buildMostamariPersonReportXlsx(trId, {
              allSupplies: true,
              preferDraft: tableOpts.preferDraft,
              rowOffset: (part - 1) * partition.partSize,
              rowLimit: partition.partSize,
            });
            return {
              name: mostamariPersonReportFilename(trId, { part, parts }),
              bytes: [new Uint8Array(buf)],
            };
          }),
          zipName,
        );
      }
      const part = Math.max(0, Math.floor(Number(url.searchParams.get("part") || 0)));
      const windowed = partition.partSize > 0 && part >= 1;
      const buf = await buildMostamariPersonReportXlsx(trId, {
        allSupplies: true,
        preferDraft: tableOpts.preferDraft,
        ...(windowed
          ? {
              rowOffset: (part - 1) * partition.partSize,
              rowLimit: partition.partSize,
            }
          : {}),
      });
      const filename = mostamariPersonReportFilename(
        trId,
        windowed
          ? {
              part,
              parts: partition.parts || part,
            }
          : undefined,
      );
      return new Response(new Uint8Array(buf), {
        status: 200,
        headers: {
          "Content-Type":
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
          "X-PayDisk-Format": "person-report",
          "X-PayDisk-Pay-Source": tableOpts.preferDraft ? "draft" : "live",
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return Response.json({ ok: false, message: msg }, { status: 500 });
    }
  }

  // Fast size probe for the UI (no file body).
  if (url.searchParams.get("estimate") === "1") {
    try {
      const rows = await countMostamariExportRows(
        trId,
        ibnScope,
        nationScope,
        tableOpts,
      );
      const bytes = estimateMostamariExportBytes(rows, format);
      return Response.json({
        ok: true,
        trId,
        format,
        ibnScope,
        nationScope,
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

  if (
    format === "moheb-xlsx" &&
    url.searchParams.get("bundle") !== "zip"
  ) {
    try {
      const chunks: string[] = [];
      for await (const text of iterateMostamariPayListExport(
        trId,
        "moheb-csv",
        ibnScope,
        nationScope,
        window,
        tableOpts,
      )) {
        chunks.push(text);
      }
      const buf = mohebCsvToXlsx(chunks.join(""));
      const xlsxName = mostamariExportFilename(
        trId,
        format,
        ibnScope,
        nationScope,
        window,
      );
      return new Response(buf, {
        status: 200,
        headers: {
          "Content-Type":
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="${xlsxName}"; filename*=UTF-8''${encodeURIComponent(xlsxName)}`,
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
          "X-PayDisk-Format": "moheb-xlsx",
          "X-PayDisk-Pay-Source": tableOpts.preferDraft ? "draft" : "live",
        },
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

  if (url.searchParams.get("bundle") === "zip") {
    const partSize = Number(url.searchParams.get("partSize") || 0);
    const rawParts = url.searchParams.get("parts");
    let parts = rawParts == null ? null : Number(rawParts);
    if (
      !Number.isInteger(partSize) ||
      partSize <= 0 ||
      partSize > 5_000_000 ||
      (parts !== null &&
        (!Number.isInteger(parts) || parts < 1 || parts > 0xffff))
    ) {
      updateMostamariExportProgress(progressId, { status: "failed" });
      return Response.json(
        { ok: false, message: "تنظیمات پارتیشن‌بندی نامعتبر است" },
        { status: 400 },
      );
    }

    if (parts === null) {
      try {
        const rows = await countMostamariExportRows(
          trId,
          ibnScope,
          nationScope,
          tableOpts,
        );
        parts = Math.max(1, Math.ceil(rows / partSize));
        updateMostamariExportProgress(progressId, {
          status: "streaming",
          rows,
          parts,
          estimatedBytes: estimateMostamariExportBytes(rows, format),
        });
      } catch (err) {
        updateMostamariExportProgress(progressId, { status: "failed" });
        const msg = err instanceof Error ? err.message : String(err);
        return Response.json({ ok: false, message: msg }, { status: 500 });
      }
    } else {
      updateMostamariExportProgress(progressId, {
        status: "streaming",
        parts,
      });
    }

    const zipName = `mostamari-${format}-${trId}-${ibnScope}-${nationScope}-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}.zip`;
    const zipIterator = iterateMostamariExportZip(
      trId,
      format,
      ibnScope,
      nationScope,
      partSize,
      parts,
      tableOpts,
      (bytesProduced) =>
        updateMostamariExportProgress(progressId, { bytesProduced }),
    );
    const zipStream = new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          const next = await zipIterator.next();
          if (next.done) {
            updateMostamariExportProgress(progressId, { status: "complete" });
            controller.close();
            return;
          }
          controller.enqueue(next.value);
        } catch (err) {
          updateMostamariExportProgress(progressId, { status: "failed" });
          controller.error(err);
        }
      },
      async cancel() {
        updateMostamariExportProgress(progressId, { status: "cancelled" });
        await zipIterator.return(undefined);
      },
    }, {
      highWaterMark: 0,
    });

    return new Response(zipStream, {
      status: 200,
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${zipName}"; filename*=UTF-8''${encodeURIComponent(zipName)}`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "X-PayDisk-Format": format,
        "X-PayDisk-Parts": String(parts),
        "X-PayDisk-Pay-Source": tableOpts.preferDraft ? "draft" : "live",
      },
    });
  }

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for await (const chunk of iterateMostamariPayListExport(
          trId,
          format,
          ibnScope,
          nationScope,
          window,
          tableOpts,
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
      "X-PayDisk-Pay-Source": tableOpts.preferDraft ? "draft" : "live",
    },
  });
}
