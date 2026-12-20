import { NextResponse } from "next/server";
import { getEffectiveAccess } from "@/lib/auth/access";
import { getSessionUser, unauthorized } from "@/lib/auth/http";
import { ensureActiveTarget } from "@/lib/db/pool";
import {
  applyMohebErrorFile,
  excludeSavedMohebFromLive,
  getMohebReturnState,
  type MohebFamily,
} from "@/lib/lab/moheb-return";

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
    const state = await getMohebReturnState(family, trId);
    return NextResponse.json(state);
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
  if (!access.canCreate && !access.canApprove) {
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
      };
      const family = parseFamily(body.family);
      const trId = Number(body.trId || 0);
      if (!family || trId <= 0 || body.action !== "exclude-live") {
        return NextResponse.json(
          { ok: false, message: "family و trId لازم است" },
          { status: 400 },
        );
      }
      const result = await excludeSavedMohebFromLive(family, trId);
      const state = await getMohebReturnState(family, trId);
      return NextResponse.json({ ...state, ...result, ok: true });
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
    for (const file of files) {
      const buf = Buffer.from(await file.arrayBuffer());
      if (buf.length) buffers.push(buf);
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
      partSize,
      partNo,
      ibnScope,
      nationScope,
      save,
    });
    return NextResponse.json(state);
  } catch (err) {
    return NextResponse.json(
      { ok: false, message: err instanceof Error ? err.message : String(err) },
      { status: 400 },
    );
  }
}
