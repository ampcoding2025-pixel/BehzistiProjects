import { NextResponse } from "next/server";
import { getSessionUser, unauthorized } from "@/lib/auth/http";
import {
  canUseMostamari,
  filterMostamariTypesByAccess,
  getEffectiveAccess,
} from "@/lib/auth/access";
import {
  currentStepsFor,
  familyRightDenied,
  listUserStepGrants,
  markTrxDeleted,
  mergeStepRights,
  recordTrxStep,
  refreshTrxStepStatus,
  stepAccessDenied,
  stepRightDenied,
} from "@/lib/lab/trx-steps";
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
  getMostamariType,
  mostamariSupplyIdsForType,
  pipelineForType,
  type MostamariTypeId,
} from "@/lib/mostamari/types";
import {
  findOpenSupplyTransaction,
  openSupplyMessage,
} from "@/lib/lab/open-supply-txn";
import {
  approveZihesab,
  isZihesabApproved,
  markZihesabPending,
} from "@/lib/lab/zihesab-approval";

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
  const access = mergeStepRights(
    await getEffectiveAccess(user.username, user.role),
    user.role === "admin" ? [] : await listUserStepGrants(user.username).catch(() => []),
    "mostamari",
  );
  const allowedTypes = filterMostamariTypesByAccess(MOSTAMARI_TYPES, access);
  const accessPayload = {
    role: access.role,
    allowedMostamariIds: access.allowedMostamariIds,
    canCreate: access.canCreate,
    canApprove: access.canApprove,
    canDownloadDiskette: access.canDownloadDiskette,
    canDownloadDraft: access.canDownloadDraft,
    canObserve: access.canObserve,
    canCancel: access.canCancel,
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

    if (action === "open-supply") {
      const typeIds = [
        ...new Set(
          (url.searchParams.get("typeIds") || url.searchParams.get("typeId") || "")
            .split(",")
            .map((x) => x.trim())
            .filter((x): x is MostamariTypeId => !!getMostamariType(x) && canUseMostamari(access, x as MostamariTypeId)),
        ),
      ];
      const supplyIds = [
        ...new Set(typeIds.flatMap((typeId) => mostamariSupplyIdsForType(typeId))),
      ];
      const open = await findOpenSupplyTransaction("mostamari", supplyIds);
      return NextResponse.json({
        ok: true,
        ...(await meta()),
        open,
        message: open ? openSupplyMessage(open) : "",
      });
    }

    if (action === "ibn-dup") {
      const data = await mostamariIbnDuplicates(
        Number(url.searchParams.get("limit") || 50),
      );
      return NextResponse.json({ ...data, ...(await meta()), ok: true });
    }

    if (trId > 0) {
      const stored = (await currentStepsFor("mostamari", [trId]).catch(() => new Map<number, string>())).get(trId) || "";
      if (stored) {
        const deniedOpen = await stepAccessDenied({
          username: user.username,
          role: user.role,
          family: "mostamari",
          stepId: stored,
          mode: "read",
        });
        if (deniedOpen) {
          return NextResponse.json({ ok: false, message: deniedOpen }, { status: 403 });
        }
      }
    }

    if (trId > 0 && action === "zihesab-owners") {
      const deniedOwners = await stepAccessDenied({
        username: user.username,
        role: user.role,
        family: "mostamari",
        stepId: "zihesab",
        mode: "read",
      });
      if (deniedOwners) {
        return NextResponse.json({ ok: false, message: deniedOwners }, { status: 403 });
      }
      return NextResponse.json({
        ok: true,
        ...(await meta()),
        owners: [],
        contacts: [],
      });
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
      const currentStep = await refreshTrxStepStatus("mostamari", trId, user.username);
      const zihesabApproved = await isZihesabApproved("mostamari", trId).catch(() => true);
      const denied = await stepAccessDenied({
        username: user.username,
        role: user.role,
        family: "mostamari",
        stepId: currentStep || "report",
        mode: "read",
      });
      if (denied) {
        return NextResponse.json({ ok: false, message: denied }, { status: 403 });
      }
      await recordTrxStep({
        family: "mostamari",
        transactionId: trId,
        stepId: currentStep || "report",
        kind: "read",
        actionName: "open",
        actor: user.username,
      });
      const typeId = (data.header.typeId ||
        url.searchParams.get("typeId") ||
        "") as MostamariTypeId | "";
      return NextResponse.json({
        ...data,
        ...(await meta()),
        types: allowedTypes,
        access: accessPayload,
        pipeline: pipelineForType(typeId || null),
        currentStep,
        zihesabApproved,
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
  const access = mergeStepRights(
    await getEffectiveAccess(user.username, user.role),
    user.role === "admin" ? [] : await listUserStepGrants(user.username).catch(() => []),
    "mostamari",
  );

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
    deleteHeader?: boolean;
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
      const deniedCreateRight = await stepRightDenied({
        username: user.username,
        role: user.role,
        family: "mostamari",
        stepId: "type",
        right: "canCreate",
      });
      if (deniedCreateRight) {
        return NextResponse.json({ ok: false, message: deniedCreateRight }, { status: 403 });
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
      const deniedCreate = await stepAccessDenied({
        username: user.username,
        role: user.role,
        family: "mostamari",
        stepId: "type",
        mode: "write",
      });
      if (deniedCreate) {
        return NextResponse.json({ ok: false, message: deniedCreate }, { status: 403 });
      }
      const openSupplyIds = [
        ...new Set(
          (createTypeIds.length ? createTypeIds : typeId ? [typeId] : []).flatMap((id) =>
            mostamariSupplyIdsForType(id),
          ),
        ),
      ];
      const openSupply = await findOpenSupplyTransaction("mostamari", openSupplyIds);
      if (openSupply) {
        return NextResponse.json(
          {
            ok: false,
            code: "open-supply",
            message: openSupplyMessage(openSupply),
            open: openSupply,
          },
          { status: 409 },
        );
      }
      const result = await labCreateMostamariTransaction({
        title: String(body?.title || ""),
        date: String(body?.date || ""),
        description: body?.description || null,
        username: user.username,
        typeId: typeId || createTypeIds[0] || null,
        typeIds: createTypeIds.length ? createTypeIds : null,
      });
      const createdId = Number((result as { trId?: number; id?: number }).trId || (result as { id?: number }).id || 0);
      if (createdId > 0) {
        await recordTrxStep({
          family: "mostamari",
          transactionId: createdId,
          stepId: "type",
          kind: "create",
          actionName: "create",
          actor: user.username,
        });
        await refreshTrxStepStatus("mostamari", createdId, user.username);
      }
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
      const deniedCalc = await stepAccessDenied({
        username: user.username,
        role: user.role,
        family: "mostamari",
        stepId: "calculate",
        mode: "write",
      });
      if (deniedCalc) {
        return NextResponse.json({ ok: false, message: deniedCalc }, { status: 403 });
      }
      const result = await labCalculateMostamari(
        trId,
        typeIds.length === 1 ? typeIds[0]! : typeIds,
      );
      await recordTrxStep({
        family: "mostamari",
        transactionId: trId,
        stepId: "calculate",
        kind: "update",
        actionName: "calculate",
        actor: user.username,
      });
      await refreshTrxStepStatus("mostamari", trId, user.username);
      return NextResponse.json({ ...result, ok: true });
    }

    if (action === "cancel-delete") {
      if (!access.canCreate && !access.canApprove && !access.canCancel) {
        return NextResponse.json(
          { ok: false, message: "لغو تراکنش برای این کاربر مجاز نیست" },
          { status: 403 },
        );
      }
      const deniedCancelRight = await familyRightDenied({
        username: user.username,
        role: user.role,
        family: "mostamari",
        right: "canCancel",
      });
      if (deniedCancelRight) {
        return NextResponse.json({ ok: false, message: deniedCancelRight }, { status: 403 });
      }
      const cancelId = Number(body?.trId || 0);
      const result = await labCancelMostamariTransaction(cancelId, {
        deleteHeader: body?.deleteHeader !== false,
      });
      await markTrxDeleted("mostamari", cancelId, user.username);
      return NextResponse.json({ ...result, ok: true, ...(await meta()) });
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
      if (action === "approve") {
        const deniedApproveRight = await stepRightDenied({
          username: user.username,
          role: user.role,
          family: "mostamari",
          stepId: "moheb",
          right: "canApprove",
        });
        if (deniedApproveRight) {
          return NextResponse.json({ ok: false, message: deniedApproveRight }, { status: 403 });
        }
      }
      const approveId = Number(body?.trId || 0);
      if (action === "approve") {
        const deniedApprove = await stepAccessDenied({
          username: user.username,
          role: user.role,
          family: "mostamari",
          stepId: "moheb",
          mode: "write",
        });
        if (deniedApprove) {
          return NextResponse.json({ ok: false, message: deniedApprove }, { status: 403 });
        }
      }
      const result = await labApproveMostamari({
        trId: approveId,
        typeId: typeIdRaw as MostamariTypeId | "cancelled",
        yearMonth: String(body?.yearMonth || ""),
        username: user.username,
        cancelled: action === "cancel" || !!body?.cancelled,
      });
      if (action === "cancel" || body?.cancelled) {
        await markTrxDeleted("mostamari", approveId, user.username);
      } else {
        await recordTrxStep({
          family: "mostamari",
          transactionId: approveId,
          stepId: "moheb",
          kind: "update",
          actionName: "approve",
          actor: user.username,
        });
        await markZihesabPending("mostamari", approveId, user.username);
        await refreshTrxStepStatus("mostamari", approveId, user.username);
      }
      return NextResponse.json({ ...result, ok: true });
    }

    if (action === "zihesab-approve") {
      if (!access.canApprove) {
        return NextResponse.json(
          { ok: false, message: "تایید ذی‌حساب برای این کاربر مجاز نیست" },
          { status: 403 },
        );
      }
      const deniedZihesabRight = await stepRightDenied({
        username: user.username,
        role: user.role,
        family: "mostamari",
        stepId: "zihesab",
        right: "canApprove",
      });
      if (deniedZihesabRight) {
        return NextResponse.json({ ok: false, message: deniedZihesabRight }, { status: 403 });
      }
      const zihesabId = Number(body?.trId || 0);
      await approveZihesab("mostamari", zihesabId, user.username);
      await recordTrxStep({
        family: "mostamari",
        transactionId: zihesabId,
        stepId: "zihesab",
        kind: "update",
        actionName: "zihesab-approve",
        actor: user.username,
      });
      await refreshTrxStepStatus("mostamari", zihesabId, user.username);
      return NextResponse.json({
        ok: true,
        ...(await meta()),
        message: "تایید ذی‌حساب ثبت شد",
      });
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
