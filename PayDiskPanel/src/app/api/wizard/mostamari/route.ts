import { NextResponse } from "next/server";
import { getSessionUser, unauthorized } from "@/lib/auth/http";
import {
  canUseMostamari,
  filterMostamariTypesByAccess,
  getEffectiveAccess,
} from "@/lib/auth/access";
import { compareMostamariCalculation } from "@/lib/armaghan/mostamari-compare";
import { compareMostamariDraftVsLive } from "@/lib/armaghan/mostamari-draft-compare";
import { assertNewSpVsSavedPeer } from "@/lib/armaghan/mostamari-sp-assert";
import {
  getMostamariTransaction,
  labApproveMostamari,
  labCalculateMostamari,
  labCancelMostamariTransaction,
  labCreateMostamariTransaction,
  mostamariApproveProgress,
  mostamariCalcProgress,
  mostamariIbnDuplicates,
  mostamariMissingIbn,
  mostamariPairDiff,
  mostamariPaymentList,
  mostamariPaymentListCount,
  mostamariReview,
} from "@/lib/lab/mostamari-writes";
import {
  addMostamariPayHolds,
  countActiveMostamariHolds,
  listMostamariPayHolds,
  markMostamariPayHoldsAssessed,
  releaseMostamariPayHolds,
} from "@/lib/lab/mostamari-pay-hold";
import { isCalcDraftEnabled } from "@/lib/lab/calc-draft";
import { labWritesEnabled } from "@/lib/lab/writes";
import {
  ensureActiveTarget,
  getActiveDbLabel,
  getDbMode,
  getDbTarget,
  isLabDb,
} from "@/lib/db/pool";
import {
  MOSTAMARI_TYPES,
  pipelineForType,
  type MostamariTypeId,
} from "@/lib/mostamari/types";

async function meta() {
  return {
    labWrites: await labWritesEnabled(),
    calcDraft: isCalcDraftEnabled(),
    dbLabel: getActiveDbLabel(),
    db: getDbTarget(),
    mode: getDbMode(),
  };
}

function forbiddenType() {
  return NextResponse.json(
    {
      ok: false,
      message: "این نوع مستمری برای حساب شما مجاز نیست",
    },
    { status: 403 },
  );
}

export async function GET(req: Request) {
  const user = await getSessionUser();
  if (!user) return unauthorized();

  await ensureActiveTarget();
  const url = new URL(req.url);
  const trId = Number(url.searchParams.get("trId") || 0);
  const action = (url.searchParams.get("action") || "").toLowerCase();
  const access = await getEffectiveAccess(user.username, user.role);
  const allowedTypes = filterMostamariTypesByAccess(MOSTAMARI_TYPES, access);
  const accessPayload = {
    role: access.role,
    allowedMostamariIds: access.allowedMostamariIds,
    canCreate: access.canCreate,
    canApprove: access.canApprove,
    canDownloadDiskette: access.canDownloadDiskette,
    canDownloadDraft: access.canDownloadDraft,
    canObserve: access.canObserve,
  };

  try {
    if (action === "pipeline") {
      const typeId = (url.searchParams.get("typeId") || "") as MostamariTypeId;
      return NextResponse.json({
        ok: true,
        ...(await meta()),
        types: allowedTypes,
        access: accessPayload,
        pipeline: pipelineForType(typeId || null),
      });
    }

    if (action === "ibn-dup") {
      const data = await mostamariIbnDuplicates(
        Number(url.searchParams.get("limit") || 50),
      );
      return NextResponse.json({ ...data, ...(await meta()), ok: true });
    }

    if (trId > 0 && action === "review") {
      const data = await mostamariReview(trId, {
        page: Number(url.searchParams.get("page") || 1),
        pageSize: Number(url.searchParams.get("pageSize") || 10),
        includeAlive: url.searchParams.get("alive") === "1",
        includeSample: url.searchParams.get("sample") === "1",
      });
      return NextResponse.json({ ...data, ...(await meta()), ok: true });
    }

    if (trId > 0 && action === "list") {
      const payScopeRaw = (url.searchParams.get("payScope") || "all").toLowerCase();
      const payScope =
        payScopeRaw === "pay" || payScopeRaw === "hold" ? payScopeRaw : "all";
      const isIranianRaw = url.searchParams.get("isIranian") || "";
      const data = await mostamariPaymentList(trId, {
        page: Number(url.searchParams.get("page") || 1),
        pageSize: Number(url.searchParams.get("pageSize") || 10),
        q: url.searchParams.get("q"),
        payScope,
        excludeMoheb: url.searchParams.get("excludeMoheb") === "1",
        filters: {
          nid: url.searchParams.get("nid"),
          birthDate: url.searchParams.get("birthDate"),
          firstName: url.searchParams.get("firstName"),
          lastName: url.searchParams.get("lastName"),
          isIranian:
            isIranianRaw === "1" || isIranianRaw === "0" ? isIranianRaw : null,
          bank: url.searchParams.get("bank"),
          province: url.searchParams.get("province"),
          city: url.searchParams.get("city"),
          center: url.searchParams.get("center"),
          accountNumber: url.searchParams.get("accountNumber"),
          sheba: url.searchParams.get("sheba"),
          receiverNid: url.searchParams.get("receiverNid"),
          money: url.searchParams.get("money"),
          marhaleFilter: url.searchParams.get("marhaleFilter"),
          mobile: url.searchParams.get("mobile"),
          madadjotype: url.searchParams.get("madadjotype"),
          khanevarDim: url.searchParams.get("khanevarDim"),
          personId: url.searchParams.get("personId"),
        },
      });
      return NextResponse.json({ ...data, ...(await meta()), ok: true });
    }

    if (trId > 0 && action === "hold-count") {
      const n = await countActiveMostamariHolds(trId);
      return NextResponse.json({ ok: true, trId, holdCount: n, ...meta() });
    }

    if (action === "hold-list") {
      const data = await listMostamariPayHolds({
        trId: trId > 0 ? trId : undefined,
        status: (url.searchParams.get("status") as
          | "pending"
          | "assessed"
          | "released"
          | "all") || "pending",
        page: Number(url.searchParams.get("page") || 1),
        pageSize: Number(url.searchParams.get("pageSize") || 10),
        q: url.searchParams.get("q") || undefined,
      });
      return NextResponse.json({ ...data, ...(await meta()), ok: true });
    }

    if (trId > 0 && action === "list-count") {
      const data = await mostamariPaymentListCount(trId, {
        excludeMoheb: url.searchParams.get("excludeMoheb") === "1",
      });
      return NextResponse.json({ ...data, ...(await meta()), ok: true });
    }

    if (trId > 0 && action === "calc-progress") {
      const data = await mostamariCalcProgress(trId);
      return NextResponse.json({ ...data, ...(await meta()), ok: true });
    }

    if (trId > 0 && action === "approve-progress") {
      const data = await mostamariApproveProgress(trId);
      return NextResponse.json({ ...data, ...(await meta()), ok: true });
    }

    if (trId > 0 && action === "compare") {
      const data = await compareMostamariCalculation(trId);
      return NextResponse.json({ ...data, ...(await meta()), ok: true });
    }

    if (trId > 0 && action === "compare-draft") {
      const data = await compareMostamariDraftVsLive(trId);
      return NextResponse.json({ ...data, ...(await meta()), ok: true });
    }

    if (trId > 0 && action === "assert-sp") {
      const peerTrId = Number(url.searchParams.get("peerTrId") || 0);
      const typeId = (url.searchParams.get("typeId") ||
        "") as MostamariTypeId | "";
      const data = await assertNewSpVsSavedPeer({
        trId,
        peerTrId,
        typeId: typeId || null,
      });
      return NextResponse.json({ ...data, ...(await meta()), ok: true });
    }

    if (trId > 0 && action === "pair-diff") {
      const peer = Number(url.searchParams.get("peerTrId") || 0);
      const data = await mostamariPairDiff(
        trId,
        peer,
        Number(url.searchParams.get("limit") || 30),
      );
      return NextResponse.json({ ...data, ...(await meta()), ok: true });
    }

    if (trId > 0 && action === "missing-ibn") {
      const typeRaw = (url.searchParams.get("typeId") || "").trim();
      const data = await mostamariMissingIbn(
        trId,
        Number(url.searchParams.get("limit") || 40),
        (typeRaw || null) as MostamariTypeId | null,
      );
      return NextResponse.json({ ...data, ...(await meta()), ok: true });
    }

    if (trId > 0) {
      const data = await getMostamariTransaction(trId);
      const typeId = (data.header.typeId ||
        url.searchParams.get("typeId") ||
        "") as MostamariTypeId | "";
      return NextResponse.json({
        ...data,
        ...(await meta()),
        types: allowedTypes,
        access: accessPayload,
        pipeline: pipelineForType(typeId || null),
        ok: true,
      });
    }

    return NextResponse.json({
      ok: true,
      ...(await meta()),
      types: allowedTypes,
      access: accessPayload,
      note: isLabDb()
        ? "lab — calculate & approve allowed"
        : "read-only — switch to lab for writes",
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

  const body = (await req.json().catch(() => null)) as {
    action?: string;
    trId?: number;
    typeId?: string;
    typeIds?: string[];
    title?: string;
    date?: string;
    description?: string;
    yearMonth?: string;
    cancelled?: boolean;
    reason?: string;
    notes?: string;
    rows?: Array<{
      personId?: number;
      accountNumber?: string;
      supplyLocationId?: number;
      nid?: string;
      firstName?: string;
      lastName?: string;
      money?: number;
    }>;
    keys?: Array<{ personId?: number; accountNumber?: string }>;
    ids?: string[];
  } | null;

  const action = String(body?.action || "").toLowerCase();

  try {
    // Hold / returns store can use local JSON when SQL CREATE is denied —
    // allow without labWrites gate.
    if (action === "hold-add") {
      const trId = Number(body?.trId || 0);
      const result = await addMostamariPayHolds({
        trId,
        rows: (body?.rows || []).map((r) => ({
          personId: Number(r.personId || 0),
          accountNumber: r.accountNumber || "",
          supplyLocationId: r.supplyLocationId ?? null,
          nid: r.nid ?? null,
          firstName: r.firstName ?? null,
          lastName: r.lastName ?? null,
          money: r.money ?? null,
        })),
        reason: body?.reason || null,
        notes: body?.notes || null,
        heldBy: user.username,
      });
      return NextResponse.json({
        ok: true,
        action: "hold-add",
        trId,
        ...result,
        message: `${result.added.toLocaleString("fa-IR")} نفر به برگشتی/عدم‌پرداخت اضافه شد`,
      });
    }

    if (action === "hold-release") {
      const trId = Number(body?.trId || 0);
      const result = await releaseMostamariPayHolds({
        trId,
        keys: (body?.keys || []).map((k) => ({
          personId: Number(k.personId || 0),
          accountNumber: k.accountNumber || "",
        })),
        heldBy: user.username,
      });
      return NextResponse.json({
        ok: true,
        action: "hold-release",
        trId,
        ...result,
        message: `${result.released.toLocaleString("fa-IR")} نفر به لیست پرداخت برگشت`,
      });
    }

    if (action === "hold-assess") {
      const result = await markMostamariPayHoldsAssessed({
        trId: body?.trId ? Number(body.trId) : undefined,
        ids: body?.ids,
      });
      return NextResponse.json({
        ok: true,
        action: "hold-assess",
        ...result,
        message: `${result.updated.toLocaleString("fa-IR")} مورد بررسی‌شده علامت خورد`,
      });
    }

    if (action === "cancel-calc") {
      const { requestCalcCancel } = await import("@/lib/lab/calc-cancel");
      requestCalcCancel(Number(body?.trId || 0));
      return NextResponse.json({ ok: true, message: "محاسبه متوقف شد" });
    }

    if (!(await labWritesEnabled())) {
      return NextResponse.json(
        {
          ok: false,
          message:
            "نوشتن/محاسبه مستمری روی این دیتابیس فعال نیست — lab یا تولید (155) با دسترسی نوشتن",
        },
        { status: 403 },
      );
    }

    if (action === "create") {
      if (!access.canCreate) {
        return NextResponse.json(
          { ok: false, message: "ایجاد تراکنش برای حساب شما مجاز نیست" },
          { status: 403 },
        );
      }
      const typeId = body?.typeId as MostamariTypeId | undefined;
      if (typeId && !canUseMostamari(access, typeId)) {
        return forbiddenType();
      }
      const createTypeIds = [
        ...new Set(
          (Array.isArray(body?.typeIds)
            ? (body.typeIds as unknown[])
            : typeId
              ? [typeId]
              : []
          )
            .map((x) => String(x || "").trim())
            .filter(Boolean),
        ),
      ] as MostamariTypeId[];
      for (const tid of createTypeIds) {
        if (!canUseMostamari(access, tid)) {
          return forbiddenType();
        }
      }
      const result = await labCreateMostamariTransaction({
        title: String(body?.title || ""),
        date: String(body?.date || ""),
        description: body?.description || null,
        username: user.username,
        typeId: typeId || createTypeIds[0] || null,
        typeIds: createTypeIds.length ? createTypeIds : null,
      });
      return NextResponse.json({ ...result, ok: true });
    }

    if (action === "calculate") {
      const trId = Number(body?.trId || 0);
      const typeIdsRaw = Array.isArray(body?.typeIds)
        ? (body.typeIds as unknown[])
        : body?.typeId
          ? [body.typeId]
          : [];
      const typeIds = [
        ...new Set(
          typeIdsRaw
            .map((x) => String(x || "").trim())
            .filter(Boolean),
        ),
      ] as MostamariTypeId[];
      if (!typeIds.length) {
        return NextResponse.json(
          { ok: false, message: "نوع مستمری لازم است" },
          { status: 400 },
        );
      }
      for (const tid of typeIds) {
        if (!canUseMostamari(access, tid)) {
          return forbiddenType();
        }
      }
      const gate = await getMostamariTransaction(trId, { countRows: false });
      if (gate.header.approved || gate.header.Ky === "CANCELLED") {
        return NextResponse.json(
          {
            ok: false,
            message:
              "پس از تایید یا کنسل، محاسبه مجدد مجاز نیست — مراحل قبل قفل هستند",
          },
          { status: 409 },
        );
      }
      const result = await labCalculateMostamari(
        trId,
        typeIds.length === 1 ? typeIds[0]! : typeIds,
      );
      return NextResponse.json({ ...result, ok: true });
    }

    if (action === "cancel-delete") {
      if (!access.canCreate && !access.canApprove) {
        return NextResponse.json(
          { ok: false, message: "لغو تراکنش برای این کاربر مجاز نیست" },
          { status: 403 },
        );
      }
      const result = await labCancelMostamariTransaction(Number(body?.trId || 0), {
        deleteHeader: body?.deleteHeader !== false,
      });
      return NextResponse.json({ ...result, ok: true, ...meta() });
    }

    if (action === "approve" || action === "cancel") {
      const typeIdRaw =
        action === "cancel" ? "cancelled" : String(body?.typeId || "");
      if (
        action !== "cancel" &&
        typeIdRaw &&
        !canUseMostamari(access, typeIdRaw)
      ) {
        return forbiddenType();
      }
      if (action === "approve" && !access.canApprove) {
        return NextResponse.json(
          { ok: false, message: "تایید برای حساب شما مجاز نیست" },
          { status: 403 },
        );
      }
      const result = await labApproveMostamari({
        trId: Number(body?.trId || 0),
        typeId: typeIdRaw as MostamariTypeId | "cancelled",
        yearMonth: String(body?.yearMonth || ""),
        username: user.username,
        cancelled: action === "cancel" || !!body?.cancelled,
      });
      return NextResponse.json({ ...result, ok: true });
    }

    return NextResponse.json(
      {
        ok: false,
        message:
          "Invalid action — create | calculate | approve | cancel | cancel-delete | hold-add | hold-release | hold-assess",
      },
      { status: 400 },
    );
  } catch (err) {
    return NextResponse.json(
      { ok: false, message: err instanceof Error ? err.message : String(err) },
      { status: 500 },
    );
  }
}
