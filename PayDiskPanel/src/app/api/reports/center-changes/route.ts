import { NextResponse } from "next/server";
import { getSessionUser, unauthorized } from "@/lib/auth/http";
import {
  CENTER_CHANGES_PAGE_SIZE,
  type CenterChangeKind,
} from "@/lib/reports/center-changes-shared";
import { parseCenterFilters } from "@/lib/reports/center-filters";
import {
  browseCentersTable,
  findBaselineSnapshotForSince,
  listCenterCities,
  listCenterProvinces,
  listCenterSnapshots,
  runCenterChangesReport,
  suggestCenters,
  takeCenterSnapshot,
} from "@/lib/reports/center-changes";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = await getSessionUser();
  if (!user) return unauthorized();

  const sp = new URL(req.url).searchParams;
  const action = (sp.get("action") || "diff").trim();

  try {
    if (action === "snapshots" || action === "versions") {
      const snapshots = await listCenterSnapshots(100);
      return NextResponse.json({ ok: true, snapshots, versions: snapshots });
    }

    if (action === "meta") {
      const provinceIdRaw = sp.get("provinceId");
      const provinceId = provinceIdRaw ? Number(provinceIdRaw) : null;
      const [provinces, cities] = await Promise.all([
        listCenterProvinces(),
        listCenterCities(
          provinceId != null && Number.isFinite(provinceId) ? provinceId : null,
        ),
      ]);
      return NextResponse.json({ ok: true, provinces, cities });
    }

    if (action === "suggest") {
      const suggestions = await suggestCenters(sp.get("q") || "", 12);
      return NextResponse.json({ ok: true, suggestions });
    }

    // Fast path: Center table only (no App DB / version work)
    if (action === "browse") {
      const filters = parseCenterFilters(sp, { defaultEnabledYes: true });
      const browse = await browseCentersTable({
        page: Number(sp.get("page") || 1) || 1,
        pageSize:
          Number(sp.get("pageSize") || CENTER_CHANGES_PAGE_SIZE) ||
          CENTER_CHANGES_PAGE_SIZE,
        q: filters.q || undefined,
        filters,
      });
      return NextResponse.json({
        ...browse,
        from: null,
        to: null,
        toIsLive: true,
        fromLabel: "—",
        toLabel: "وضعیت فعلی (زنده)",
        baseline: null,
        versions: [],
        summaries: { added: 0, deleted: 0, updated: 0, total: 0 },
        filters,
      });
    }

    const kindRaw = (sp.get("kind") || "all").trim();
    const kind = (
      ["all", "added", "deleted", "updated", "unchanged"].includes(kindRaw)
        ? kindRaw
        : "all"
    ) as CenterChangeKind | "all";

    const toRaw = (sp.get("toId") || sp.get("to") || "live").trim();
    const toId =
      toRaw === "live" || toRaw === ""
        ? ("live" as const)
        : Number(toRaw);

    const fromRaw = sp.get("fromId") || sp.get("from") || sp.get("snapshotId");
    let fromId = fromRaw ? Number(fromRaw) : null;
    const since =
      (sp.get("since") || sp.get("changedSince") || "").trim() || "";
    if (
      !(fromId != null && Number.isFinite(fromId)) &&
      /^\d{4}-\d{2}-\d{2}$/.test(since)
    ) {
      const baseline = await findBaselineSnapshotForSince(since);
      if (baseline) fromId = baseline.id;
    }
    const compareRaw = (sp.get("compare") || "").trim().toLowerCase();
    const compare =
      compareRaw === "1" ||
      compareRaw === "true" ||
      compareRaw === "yes" ||
      (fromId != null && Number.isFinite(fromId)) ||
      /^\d{4}-\d{2}-\d{2}$/.test(since);

    const result = await runCenterChangesReport({
      fromId: fromId != null && Number.isFinite(fromId) ? fromId : null,
      toId: toId === "live" || Number.isFinite(toId) ? toId : "live",
      compare,
      kind,
      page: Number(sp.get("page") || 1) || 1,
      pageSize:
        Number(sp.get("pageSize") || CENTER_CHANGES_PAGE_SIZE) ||
        CENTER_CHANGES_PAGE_SIZE,
      q: sp.get("q") || undefined,
    });
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        message: err instanceof Error ? err.message : String(err),
      },
      { status: 500 },
    );
  }
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return unauthorized();

  try {
    const body = (await req.json().catch(() => ({}))) as {
      note?: string;
    };
    const snapshot = await takeCenterSnapshot({
      actor: user.username,
      note: body.note || null,
    });
    return NextResponse.json({ ok: true, snapshot, version: snapshot });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        message: err instanceof Error ? err.message : String(err),
      },
      { status: 500 },
    );
  }
}
