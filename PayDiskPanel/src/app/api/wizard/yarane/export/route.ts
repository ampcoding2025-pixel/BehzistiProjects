import { getEffectiveAccess } from "@/lib/auth/access";
import { forbidden, getSessionUser, unauthorized } from "@/lib/auth/http";
import { ensureActiveTarget } from "@/lib/db/pool";
import { yaraneLiveHasRows } from "@/lib/lab/calc-draft";
import {
  countYaraneExportRows,
  countYaraneMohebCenterRows,
  iterateYaranePayListExport,
  listYaraneMohebCenterIds,
  listYaraneMohebPartitionKeys,
  parseYaraneExportIbnScope,
  parseYaraneExportNationScope,
  parseYaraneExportWindow,
  yaraneExportFilename,
  yaraneExportMime,
} from "@/lib/lab/yarane-export";
import { parseExportPartition, zipResponse, zipStreamFromParts } from "@/lib/lab/export-zip";
import { formatExportSizeFa } from "@/lib/lab/mostamari-export";
import {
  YARANE_EXPORT_FORMATS,
  type YaraneExportFormat,
} from "@/lib/yarane/export-formats";

export const runtime = "nodejs";
export const maxDuration = 300;

function xlsxResponse(buf: Buffer, filename: string, extra?: Record<string, string>) {
  return new Response(new Uint8Array(buf), {
    status: 200,
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Length": String(buf.length),
      ...extra,
    },
  });
}

export async function GET(req: Request) {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  const url = new URL(req.url);
  const { currentStepsFor, listUserStepGrants, mergeStepRights, recordTrxStep, stepAccessDenied, stepRightDenied } = await import("@/lib/lab/trx-steps");
  const access = mergeStepRights(
    await getEffectiveAccess(user.username, user.role),
    user.role === "admin" ? [] : await listUserStepGrants(user.username).catch(() => []),
    "yarane",
  );
  const exportTrId = Number(new URL(req.url).searchParams.get("trId") || 0);
  const exportStep =
    (exportTrId > 0
      ? (await currentStepsFor("yarane", [exportTrId]).catch(() => new Map<number, string>())).get(exportTrId)
      : "") || "moheb";
  const deniedExport = await stepAccessDenied({
    username: user.username,
    role: user.role,
    family: "yarane",
    stepId: exportStep,
    mode: "read",
  });
  if (!deniedExport && exportTrId > 0) {
    await recordTrxStep({
      family: "yarane",
      transactionId: exportTrId,
      stepId: exportStep,
      kind: "read",
      actionName: "export",
      actor: user.username,
    });
  }
  if (deniedExport) {
    return new Response(JSON.stringify({ ok: false, message: deniedExport }), {
      status: 403,
      headers: { "Content-Type": "application/json" },
    });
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
  if (format === "moheb-xlsx" || format === "moheb-csv") {
    const { loadMohebPartSize } = await import("@/lib/lab/moheb-part-size");
    url.searchParams.set("partSize", String(await loadMohebPartSize()));
  }
  const partition = parseExportPartition(url.searchParams);
  const window = parseYaraneExportWindow(url.searchParams);

  if (!Number.isFinite(trId) || trId <= 0) {
    return new Response(JSON.stringify({ ok: false, message: "trId نامعتبر" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  // Written to the main table → download that table. Otherwise the draft table.
  const { moveSupply2MultiSupplyPersons } = await import(
    "@/lib/lab/persons-with-multiple-supply-id"
  );
  const availabilityOnly =
    format === "night-care-report" && url.searchParams.get("available") === "1";
  if (!availabilityOnly) await moveSupply2MultiSupplyPersons(trId);
  const written = await yaraneLiveHasRows(trId);
  const fromDraft = !written;
  if (fromDraft) {
    if (!access.canDownloadDraft && !access.canDownloadDiskette) {
      return forbidden(
        "شما دسترسی «دانلود پیش‌نویس» ندارید — از ادمین در تنظیمات دسترسی بخواهید.",
      );
    }
    const deniedDraftRight = await stepRightDenied({
      username: user.username,
      role: user.role,
      family: "yarane",
      stepId: exportStep,
      right: access.canDownloadDraft ? "canDownloadDraft" : "canDownloadDiskette",
    });
    if (deniedDraftRight) return forbidden(deniedDraftRight);
  } else if (!access.canDownloadDiskette) {
    return forbidden("دانلود دیسکت برای این کاربر مجاز نیست");
  } else {
    const deniedDiskRight = await stepRightDenied({
      username: user.username,
      role: user.role,
      family: "yarane",
      stepId: exportStep,
      right: "canDownloadDiskette",
    });
    if (deniedDiskRight) return forbidden(deniedDiskRight);
  }

  const payTable: "dbo.PayedMakeOvers_Draft" | "dbo.PayedMakeOvers" =
    fromDraft ? "dbo.PayedMakeOvers_Draft" : "dbo.PayedMakeOvers";

  if (availabilityOnly) {
    const { hasYaraneNightCareRows } = await import(
      "@/lib/lab/yarane-night-care-report"
    );
    const available = await hasYaraneNightCareRows(trId, payTable);
    return Response.json({ ok: true, trId, format, available });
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

  async function countRows(): Promise<number> {
    if (format === "person-report") {
      const { countYaraneCenterSummaryRows } = await import(
        "@/lib/lab/yarane-center-summary-report"
      );
      return countYaraneCenterSummaryRows(trId);
    }
    if (format === "budget-form") {
      const { countYaraneBudgetFormRows } = await import(
        "@/lib/lab/yarane-center-report"
      );
      return countYaraneBudgetFormRows(trId);
    }
    if (format === "night-care-report") {
      const { countYaraneNightCareReportRows } = await import(
        "@/lib/lab/yarane-night-care-report"
      );
      return countYaraneNightCareReportRows(trId, payTable, ibnScope);
    }
    if (format === "kalabarg") {
      return countYaraneExportRows(trId, ibnScope, {
        payTable,
        nationScope,
      });
    }
    if (format === "financial-doc") {
      const {
        buildYaraneFinancialDocMatrix,
        countYaraneFinancialDocDataRows,
      } = await import("@/lib/lab/yarane-financial-doc");
      const matrix = await buildYaraneFinancialDocMatrix(trId, ibnScope);
      return countYaraneFinancialDocDataRows(matrix);
    }
    if (format === "moheb-csv" || format === "moheb-xlsx") {
      return countYaraneMohebCenterRows(trId, ibnScope, { payTable, nationScope });
    }
    return countYaraneExportRows(trId, ibnScope, { payTable, nationScope });
  }

  async function yaraneMohebXlsx(
    partWindow?: { offset: number; limit: number } | null,
  ): Promise<Buffer> {
    const { listYaraneMohebCenterIds } = await import("@/lib/lab/yarane-export");
    const { buildHighlightedMohebXlsx, collectYaraneMohebRows } = await import(
      "@/lib/lab/yarane-moheb-xlsx"
    );
    const chunks: string[] = [];
    for await (const text of iterateYaranePayListExport(
      trId,
      "moheb-csv",
      ibnScope,
      { payTable, nationScope, window: partWindow },
    )) {
      chunks.push(text);
    }
    const centerIds = await listYaraneMohebCenterIds(trId, ibnScope, {
      payTable,
      nationScope,
      window: partWindow,
    });
    const rows = await collectYaraneMohebRows(trId, chunks.join(""), centerIds);
    return buildHighlightedMohebXlsx(rows);
  }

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
      const stored = await loadDiskettePartitionKeys("yarane", trId);
      if (!stored?.keys.length) {
        return Response.json(
          { ok: false, message: "اندازه پارتیشن این دانلود ثبت نشده است" },
          { status: 400 },
        );
      }
      const current = await listYaraneMohebPartitionKeys(trId, ibnScope, {
        payTable,
        nationScope,
      });
      const alive = new Set(current.map((row) => row.key));
      const retryKeys: Record<string, Array<{ key: string; sheba: string }>> = {};
      const parts = [...new Set(retryParts)].sort((a, b) => a - b);
      const { zipResponse, zipStreamFromParts } = await import("@/lib/lab/export-zip");
      return zipResponse(
        zipStreamFromParts(parts.length, async (index) => {
          const part = parts[index - 1]!;
          const original = slicePartitionKeys(stored.keys, stored.partSize, part);
          const kept = original.filter((row) => alive.has(row.key));
          retryKeys[String(part)] = kept;
          const wanted = new Set(kept.map((row) => row.key));
          const chunks: string[] = [];
          for await (const text of iterateYaranePayListExport(trId, "moheb-csv", ibnScope, {
            payTable,
            nationScope,
          })) {
            chunks.push(text);
          }
          const { collectYaraneMohebRows, buildHighlightedMohebXlsx } = await import(
            "@/lib/lab/yarane-moheb-xlsx"
          );
          const centerIds = await listYaraneMohebCenterIds(trId, ibnScope, {
            payTable,
            nationScope,
          });
          const rows = (await collectYaraneMohebRows(trId, chunks.join(""), centerIds)).filter(
            (row) => wanted.has(row.centerId),
          );
          const order = new Map(kept.map((row, i) => [row.key, i]));
          rows.sort((a, b) => (order.get(a.centerId) ?? 0) - (order.get(b.centerId) ?? 0));
          if (index === parts.length) {
            await markMohebPartsRedownloaded("yarane", trId, retryKeys);
          }
          return {
            name: yaraneExportFilename(trId, "moheb-xlsx", ibnScope, {
              draft: fromDraft,
              nationScope,
              part,
              parts: stored.partCount,
            }),
            bytes: [new Uint8Array(buildHighlightedMohebXlsx(rows))],
          };
        }),
        `yarane-moheb-${trId}-retry.zip`,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return Response.json({ ok: false, message: msg }, { status: 500 });
    }
  }

  if (
    (format === "moheb-xlsx" || format === "moheb-csv") &&
    url.searchParams.get("estimate") !== "1" &&
    partition.partSize > 0
  ) {
    const { recordDiskettePartition } = await import("@/lib/lab/diskette-partition");
    await recordDiskettePartition({
      family: "yarane",
      trId,
      partSize: partition.partSize,
      format,
      ibnScope,
      nationScope,
      draft: fromDraft,
    });
  }

  if (url.searchParams.get("estimate") === "1") {
    try {
      const rows = await countRows();
      const bytes = Math.max(4096, rows * (format === "person-report" ? 120 : 180));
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

  const filename = yaraneExportFilename(trId, format, ibnScope, {
    draft: fromDraft,
    nationScope,
    part: window ? Math.floor(window.offset / Math.max(1, window.limit)) + 1 : undefined,
    parts: partition.parts || undefined,
  });
  const mime = yaraneExportMime(format);

  async function buildBinaryPart(
    part: number,
    parts: number,
  ): Promise<{ name: string; bytes: Uint8Array }> {
    const partWindow = {
      offset: (part - 1) * partition.partSize,
      limit: partition.partSize,
    };
    if (format === "person-report") {
      const { buildYaraneCenterSummaryXlsx, yaraneCenterSummaryFilename } =
        await import("@/lib/lab/yarane-center-summary-report");
      const buf = await buildYaraneCenterSummaryXlsx(trId, partWindow);
      return {
        name: yaraneCenterSummaryFilename(trId, { part, parts }),
        bytes: new Uint8Array(buf),
      };
    }
    if (format === "budget-form") {
      const { buildYaraneBudgetFormXlsx, yaraneBudgetFormFilename } =
        await import("@/lib/lab/yarane-center-report");
      const buf = await buildYaraneBudgetFormXlsx(trId, partWindow);
      return {
        name: yaraneBudgetFormFilename(trId, { part, parts }),
        bytes: new Uint8Array(buf),
      };
    }
    if (format === "night-care-report") {
      const {
        buildYaraneNightCareReportXlsx,
        yaraneNightCareReportFilename,
      } = await import("@/lib/lab/yarane-night-care-report");
      const buf = await buildYaraneNightCareReportXlsx(
        trId,
        payTable,
        ibnScope,
        partWindow,
      );
      return {
        name: yaraneNightCareReportFilename(trId, { part, parts }),
        bytes: new Uint8Array(buf),
      };
    }
    if (format === "kalabarg") {
      const {
        buildYaraneKalabargXlsx,
        yaraneKalabargFilename,
      } = await import("@/lib/lab/yarane-kalabarg-report");
      const buf = await buildYaraneKalabargXlsx(
        trId,
        ibnScope,
        nationScope,
        { payTable, window: partWindow },
      );
      return {
        name: yaraneKalabargFilename(trId, ibnScope, { part, parts }),
        bytes: new Uint8Array(buf),
      };
    }
    if (format === "moheb-xlsx") {
      const buf = await yaraneMohebXlsx(partWindow);
      return {
        name: yaraneExportFilename(trId, format, ibnScope, {
          draft: fromDraft,
          nationScope,
          part,
          parts,
        }),
        bytes: new Uint8Array(buf),
      };
    }
    const { buildYaraneFinancialDocXlsx, yaraneFinancialDocFilename } =
      await import("@/lib/lab/yarane-financial-doc");
    const buf = await buildYaraneFinancialDocXlsx(trId, ibnScope, partWindow);
    return {
      name: yaraneFinancialDocFilename(trId, ibnScope, { part, parts }),
      bytes: new Uint8Array(buf),
    };
  }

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
    try {
      const rows = await countRows();
      const parts = Math.max(
        1,
        Math.ceil(Math.max(rows, 1) / partition.partSize),
      );
      const zipName = `yarane-${format}-${trId}-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}.zip`;
      const encoder = new TextEncoder();
      const binary =
        format === "person-report" ||
        format === "budget-form" ||
        format === "night-care-report" ||
        format === "kalabarg" ||
        format === "financial-doc" ||
        format === "moheb-xlsx";
      return zipResponse(
        zipStreamFromParts(parts, async (part) => {
          if (binary) {
            const built = await buildBinaryPart(part, parts);
            return { name: built.name, bytes: [built.bytes] };
          }
          return {
            name: yaraneExportFilename(trId, format, ibnScope, {
              draft: fromDraft,
              nationScope,
              part,
              parts,
            }),
            bytes: (async function* () {
              for await (const chunk of iterateYaranePayListExport(
                trId,
                format,
                ibnScope,
                {
                  payTable,
                  nationScope,
                  window: {
                    offset: (part - 1) * partition.partSize,
                    limit: partition.partSize,
                  },
                },
              )) {
                yield encoder.encode(chunk);
              }
            })(),
          };
        }),
        zipName,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return Response.json({ ok: false, message: msg }, { status: 500 });
    }
  }

  if (format === "moheb-xlsx") {
    try {
      const buf = await yaraneMohebXlsx(window);
      const xlsxName = yaraneExportFilename(trId, format, ibnScope, {
        draft: fromDraft,
        nationScope,
        part: window
          ? Math.floor(window.offset / Math.max(1, window.limit)) + 1
          : undefined,
        parts: partition.parts || undefined,
      });
      return xlsxResponse(buf, xlsxName, {
        "X-PayDisk-Format": "moheb-xlsx",
        "X-PayDisk-Pay-Source": fromDraft ? "draft" : "live",
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return new Response(JSON.stringify({ ok: false, message: msg }), {
        status: 500,
        headers: { "Content-Type": "application/json" },
      });
    }
  }

  // Real Excel workbook — binary buffer (not streamed text).
  if (format === "person-report") {
    try {
      const { buildYaraneCenterSummaryXlsx, yaraneCenterSummaryFilename } =
        await import("@/lib/lab/yarane-center-summary-report");
      const buf = await buildYaraneCenterSummaryXlsx(trId, window);
      const xlsxName = yaraneCenterSummaryFilename(
        trId,
        window && partition.parts
          ? {
              part: Math.floor(window.offset / window.limit) + 1,
              parts: partition.parts,
            }
          : undefined,
      );
      return xlsxResponse(buf, xlsxName, {
        "X-PayDisk-Format": "person-report",
        "X-PayDisk-Pay-Source": fromDraft ? "draft" : "live",
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return new Response(JSON.stringify({ ok: false, message: msg }), {
        status: 500,
        headers: { "Content-Type": "application/json" },
      });
    }
  }

  if (format === "budget-form") {
    try {
      const { buildYaraneBudgetFormXlsx, yaraneBudgetFormFilename } =
        await import("@/lib/lab/yarane-center-report");
      const buf = await buildYaraneBudgetFormXlsx(trId, window);
      const xlsxName = yaraneBudgetFormFilename(
        trId,
        window && partition.parts
          ? {
              part: Math.floor(window.offset / window.limit) + 1,
              parts: partition.parts,
            }
          : undefined,
      );
      return xlsxResponse(buf, xlsxName);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return new Response(JSON.stringify({ ok: false, message: msg }), {
        status: 500,
        headers: { "Content-Type": "application/json" },
      });
    }
  }

  if (format === "night-care-report") {
    try {
      const {
        buildYaraneNightCareReportXlsx,
        yaraneNightCareReportFilename,
      } = await import("@/lib/lab/yarane-night-care-report");
      const buf = await buildYaraneNightCareReportXlsx(
        trId,
        payTable,
        ibnScope,
        window,
      );
      return xlsxResponse(
        buf,
        yaraneNightCareReportFilename(
          trId,
          window && partition.parts
            ? {
                part: Math.floor(window.offset / window.limit) + 1,
                parts: partition.parts,
              }
            : undefined,
        ),
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return new Response(JSON.stringify({ ok: false, message: msg }), {
        status: 500,
        headers: { "Content-Type": "application/json" },
      });
    }
  }

  if (format === "kalabarg") {
    try {
      const {
        buildYaraneKalabargXlsx,
        yaraneKalabargFilename,
      } = await import("@/lib/lab/yarane-kalabarg-report");
      const buf = await buildYaraneKalabargXlsx(trId, ibnScope, nationScope, {
        payTable,
        window,
      });
      return xlsxResponse(
        buf,
        yaraneKalabargFilename(
          trId,
          ibnScope,
          window && partition.parts
            ? {
                part: Math.floor(window.offset / window.limit) + 1,
                parts: partition.parts,
              }
            : undefined,
        ),
        {
          "X-PayDisk-Format": "kalabarg",
          "X-PayDisk-Pay-Source": fromDraft ? "draft" : "live",
        },
      );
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
      const buf = await buildYaraneFinancialDocXlsx(trId, ibnScope, window);
      const xlsxName = yaraneFinancialDocFilename(
        trId,
        ibnScope,
        window && partition.parts
          ? {
              part: Math.floor(window.offset / window.limit) + 1,
              parts: partition.parts,
            }
          : undefined,
      );
      return xlsxResponse(buf, xlsxName);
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
            payTable,
            nationScope,
            window,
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
      "X-PayDisk-Pay-Source": fromDraft ? "draft" : "live",
    },
  });
}
