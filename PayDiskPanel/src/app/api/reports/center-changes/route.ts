import { NextResponse } from "next/server";
import { getSessionUser, unauthorized } from "@/lib/auth/http";
import type { CenterChangeKind } from "@/lib/reports/center-changes-shared";
import {
  listCenterSnapshots,
  runCenterChangesReport,
  takeCenterSnapshot,
} from "@/lib/reports/center-changes";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = await getSessionUser();
  if (!user) return unauthorized();

  const sp = new URL(req.url).searchParams;
  const action = (sp.get("action") || "diff").trim();

  try {
    if (action === "snapshots") {
      const snapshots = await listCenterSnapshots(30);
      return NextResponse.json({ ok: true, snapshots });
    }

    const kindRaw = (sp.get("kind") || "all").trim();
    const kind = (
      ["all", "added", "deleted", "updated"].includes(kindRaw)
        ? kindRaw
        : "all"
    ) as CenterChangeKind | "all";

    const result = await runCenterChangesReport({
      snapshotId: sp.get("snapshotId")
        ? Number(sp.get("snapshotId"))
        : undefined,
      kind,
      page: Number(sp.get("page") || 1) || 1,
      pageSize: Number(sp.get("pageSize") || 30) || 30,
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
    return NextResponse.json({ ok: true, snapshot });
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
