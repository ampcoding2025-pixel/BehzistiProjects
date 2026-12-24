import { NextResponse } from "next/server";
import { getEffectiveAccess } from "@/lib/auth/access";
import { getSessionUser, unauthorized } from "@/lib/auth/http";
import { ensureActiveTarget } from "@/lib/db/pool";
import {
  applyMohebErrorFile,
  decideMohebReturnRow,
  excludeYarane889RequestedShebas,
  excludeSavedMohebFromLive,
  getMohebReturnState,
  type MohebFamily,
} from "@/lib/lab/moheb-return";
import {
  clearMohebPartitionRecheck,
  loadDiskettePartition,
} from "@/lib/lab/diskette-partition";

export const runtime = "nodejs";
export const maxDuration = 300;

function parseFamily(raw: unknown): MohebFamily | null {
  const v = String(raw || "").trim().toLowerCase();
  if (v === "mostamari" || v === "yarane") return v;
  return null;
}

export async function GET(req: Request) {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  await ensureActiveTarget();
  const url = new URL(req.url);
  const family = parseFamily(url.searchParams.get("family"));
  const trId = Number(url.searchParams.get("trId") || 0);
  if (!family || trId <= 0) {
    return NextResponse.json(
      { ok: false, message: "family و trId لازم است" },
      { status: 400 },
    );
  }
  try {
    const summary = url.searchParams.get("summary") !== "0";
    const state = await getMohebReturnState(family, trId, { summary });
    const access = await getEffectiveAccess(user.username, user.role);
    const partition = await loadDiskettePartition(family, trId).catch(() => null);
    return NextResponse.json({
      ...state,
      partition,
      canManageReturns: user.role === "admin" || access.canApprove,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, message: err instanceof Error ? err.message : String(err) },
      { status: 500 },
    );
  }
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  await ensureActiveTarget();
  const access = await getEffectiveAccess(user.username, user.role);
  if (user.role !== "admin" && !access.canCreate && !access.canApprove) {
    return NextResponse.json(
      { ok: false, message: "بارگذاری فایل محب برای این کاربر مجاز نیست" },
      { status: 403 },
    );
  }

  const contentType = req.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    try {
      const body = (await req.json()) as {
        family?: string;
        trId?: number;
        action?: string;
        returnId?: number;
        decision?: string;
        apply?: boolean;
      };
      const family = parseFamily(body.family);
      const trId = Number(body.trId || 0);
      if (!family || trId <= 0) {
        return NextResponse.json(
          { ok: false, message: "family و trId لازم است" },
          { status: 400 },
        );
      }
      if (body.action === "exclude-requested-shebas") {
        if (user.role !== "admin" || family !== "yarane" || trId !== 889) {
          return NextResponse.json(
            { ok: false, message: "این اقدام فقط برای ادمین و تراکنش یارانه #889 مجاز است" },
            { status: 403 },
          );
        }
        const result = await excludeYarane889RequestedShebas(body.apply === true);
        return NextResponse.json({ ok: true, trId, result });
      }
      if (body.action === "moheb-recheck-clear") {
        const partition = await clearMohebPartitionRecheck(family, trId);
        const state = await getMohebReturnState(family, trId);
        return NextResponse.json({ ...state, partition, ok: true });
      }
      if (body.action === "exclude-live") {
        const result = await excludeSavedMohebFromLive(family, trId);
        const state = await getMohebReturnState(family, trId);
        return NextResponse.json({ ...state, ...result, ok: true });
      }
      if (body.action === "return-row") {
        if (user.role !== "admin" && !access.canApprove) {
          return NextResponse.json(
            { ok: false, message: "تایید یا حذف ردیف برگشتی محب مجاز نیست" },
            { status: 403 },
          );
        }
        const returnId = Number(body.returnId || 0);
        const decision =
          body.decision === "approved" || body.decision === "removed"
            ? body.decision
            : null;
        if (returnId <= 0 || !decision) {
          return NextResponse.json(
            { ok: false, message: "شناسه برگشتی یا اقدام نامعتبر است" },
            { status: 400 },
          );
        }
        const result = await decideMohebReturnRow({
          family,
          trId,
          returnId,
          decision,
          actor: user.username,
        });
        const state = await getMohebReturnState(family, trId);
        return NextResponse.json({ ...state, ...result, ok: true });
      }
      return NextResponse.json(
        { ok: false, message: "اقدام برگشتی محب نامعتبر است" },
        { status: 400 },
      );
    } catch (err) {
      return NextResponse.json(
        { ok: false, message: err instanceof Error ? err.message : String(err) },
        { status: 400 },
      );
    }
  }

  try {
    const form = await req.formData();
    const family = parseFamily(form.get("family"));
    const trId = Number(form.get("trId") || 0);
    const files = [...form.getAll("files"), ...form.getAll("file")].filter(
      (item): item is File => item instanceof File,
    );
    const save = String(form.get("save") || "") === "1";
    const partSize = Number(form.get("partSize") || 0);
    const partNo = Number(form.get("partNo") || 0);
    const ibnRaw = String(form.get("ibn") || "all");
    const nationRaw = String(form.get("nation") || "all");
    const ibnScope =
      ibnRaw === "with-ibn" || ibnRaw === "without-ibn" ? ibnRaw : "all";
    const nationScope =
      nationRaw === "iranian" || nationRaw === "non-iranian" ? nationRaw : "all";
    if (!family || trId <= 0) {
      return NextResponse.json(
        { ok: false, message: "family و trId لازم است" },
        { status: 400 },
      );
    }
    if (!files.length) {
      return NextResponse.json(
        { ok: false, message: "فایل اکسل محب را انتخاب کنید" },
        { status: 400 },
      );
    }
    const buffers: Buffer[] = [];
    const fileNames: string[] = [];
    for (const file of files) {
      const buf = Buffer.from(await file.arrayBuffer());
      if (buf.length) {
        buffers.push(buf);
        fileNames.push(file.name || "");
      }
    }
    if (!buffers.length) {
      return NextResponse.json(
        { ok: false, message: "فایل خالی است" },
        { status: 400 },
      );
    }
    const state = await applyMohebErrorFile({
      family,
      trId,
      files: buffers,
      fileNames,
      partSize,
      partNo,
      ibnScope,
      nationScope,
      save,
    });
    const partition = await loadDiskettePartition(family, trId).catch(() => null);
    return NextResponse.json({ ...state, partition });
  } catch (err) {
    return NextResponse.json(
      { ok: false, message: err instanceof Error ? err.message : String(err) },
      { status: 400 },
    );
  }
}
