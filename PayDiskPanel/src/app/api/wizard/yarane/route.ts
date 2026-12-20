import { NextResponse } from "next/server";
import {
  canUseSupply,
  filterTypesByAccess,
  getEffectiveAccess,
} from "@/lib/auth/access";
import { canRunWorker } from "@/lib/auth/users";
import { forbidden, getSessionUser, unauthorized } from "@/lib/auth/http";
import { loadYaraneWizardTxn } from "@/lib/armaghan/inspect";
import { compareYaraneCalculation } from "@/lib/armaghan/yarane-compare";
import { ensureActiveTarget, getActiveDbLabel, getDbTarget } from "@/lib/db/pool";
import { isCalcDraftEnabled } from "@/lib/lab/calc-draft";
import {
  labApproveYarane,
  labCalculateYarane,
  labCancelYaraneTransaction,
  labCreateYaraneTransaction,
  labReviewYarane,
  labWritesEnabled,
  labYaranePersonList,
  labYaraneThresholds,
} from "@/lib/lab/writes";
import {
  assertYaraneCreateAllowed,
  listYaraneSchedule,
  yaraneTransactionWrittenToMain,
} from "@/lib/lab/yarane-schedule";
import {
  clearYaraneDeviationCache,
  labYaraneShebaDeviations,
} from "@/lib/sayah/yarane-deviations";
import {
  YARANE_DOC_TYPES,
  YARANE_EXTRA_TYPES,
  inferWizardStep,
  isKnownYaraneSupply,
  normalizeWizardStep,
} from "@/lib/wizard/yarane-types";
import {
  yaraneDraftHasRows,
  yaraneLiveHasRows,
} from "@/lib/lab/calc-draft";

export async function GET(req: Request) {
  const user = await getSessionUser();
  if (!user) return unauthorized();

  await ensureActiveTarget();
  const url = new URL(req.url);
  const trId = Number(url.searchParams.get("trId") || 0);
  const action = (url.searchParams.get("action") || "").toLowerCase();
  const access = await getEffectiveAccess(user.username, user.role);

  const base = {
    ok: true as const,
    labWrites: await labWritesEnabled(),
    calcDraft: isCalcDraftEnabled(),
    db: getDbTarget(),
    dbLabel: getActiveDbLabel(),
    types: filterTypesByAccess(YARANE_DOC_TYPES, access),
    extraTypes: filterTypesByAccess(YARANE_EXTRA_TYPES, access),
    access: {
      role: access.role,
      allowedSupplyIds: access.allowedSupplyIds,
      allowedMostamariIds: access.allowedMostamariIds,
      canCreate: access.canCreate,
      canApprove: access.canApprove,
      canDownloadDiskette: access.canDownloadDiskette,
      canDownloadDraft: access.canDownloadDraft,
      canObserve: access.canObserve,
      canCancel: access.canCancel,
    },
  };

  if (action === "schedule") {
    try {
      const raw = (url.searchParams.get("supplyIds") || "")
        .split(",")
        .map((n) => Number(n.trim()))
        .filter((n) => Number.isFinite(n) && n > 0);
      const rows = (await listYaraneSchedule()).filter(
        (row) =>
          (!raw.length || raw.includes(row.supplyLocationId)) &&
          canUseSupply(access, row.supplyLocationId),
      );
      return NextResponse.json({ ...base, ok: true, rows });
    } catch (err) {
      return NextResponse.json(
        {
          ...base,
          ok: false,
          message: err instanceof Error ? err.message : String(err),
        },
        { status: 500 },
      );
    }
  }

  if (trId > 0 && action === "compare") {
    try {
      const data = await compareYaraneCalculation(trId);
      return NextResponse.json({ ...data, ...base, ok: true });
    } catch (err) {
      return NextResponse.json(
        {
          ...base,
          ok: false,
          message: err instanceof Error ? err.message : String(err),
        },
        { status: 500 },
      );
    }
  }

  if (!trId) return NextResponse.json(base);

  try {
    // Always light read-pool load (never write-pool review / sample joins on open).
    const t = await loadYaraneWizardTxn(trId);
    if (!t) {
      return NextResponse.json(
        { ...base, ok: false, message: "تراکنش یافت نشد" },
        { status: 404 },
      );
    }

    const hasDraft = await yaraneDraftHasRows(t.trId);
    const hasLive = await yaraneLiveHasRows(t.trId);
    const paySource = hasLive ? "live" : hasDraft ? "draft" : "none";
    // Draft calc rows already counted in loadYaraneWizardTxn; fallback if flag/table race.
    const effectivePayed =
      t.payedRows > 0 ? t.payedRows : hasDraft || hasLive ? 1 : 0;
    const step = inferWizardStep({
      payedRows: effectivePayed,
      key2: t.key2,
      approved: t.approved,
    });

    return NextResponse.json({
      ...base,
      transaction: {
        trId: t.trId,
        title: t.title,
        date: t.date,
        key2: t.key2,
        key3: t.key3,
        supplyLocationId: t.supplyLocationId,
        supplyLocationIds: Array.isArray(t.supplyLocationIds)
          ? t.supplyLocationIds
          : t.supplyLocationId
            ? [t.supplyLocationId]
            : [],
        payedRows: effectivePayed > 0 && t.payedRows === 0 ? effectivePayed : t.payedRows,
        supplyCount: t.supplyCount,
        subsidySum: t.subsidySum,
        sampleRows: [],
        samplePage: 1,
        sampleTotalPages: 1,
        sampleTotal: t.payedRows > 0 ? t.payedRows : effectivePayed,
        supplies: [],
        approved: t.approved,
        writtenToMain: hasLive,
        paySource,
        step: normalizeWizardStep(step),
      },
    });
  } catch (err) {
    return NextResponse.json(
      {
        ...base,
        ok: false,
        message: err instanceof Error ? err.message : String(err),
      },
      { status: 500 },
    );
  }
}

type Body = {
  action?: string;
  title?: string;
  date?: string;
  description?: string;
  supplyLocationId?: number;
  /** Multi-supply create and calc. */
  supplyLocationIds?: number[];
  trId?: number;
  page?: number;
  pageSize?: number;
  /** person_list: all | with-ibn | without-ibn */
  ibnScope?: string;
  /** review: load sample table (default true) */
  includeSample?: boolean;
  /** sheba_deviations: max centers to check via Sayah */
  sayahLimit?: number;
  /** sheba_deviations: force fresh Sayah (ignore server cache) */
  refreshSayah?: boolean;
  /** cancel: also delete transaction header (default true) */
  deleteHeader?: boolean;
};

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  if (!canRunWorker(user.role)) return forbidden("فقط اپراتور/ادمین");

  await ensureActiveTarget();

  let body: Body = {};
  try {
    body = (await req.json()) as Body;
  } catch {
    body = {};
  }

  const action = body.action || "";
  const readOnlyActions = new Set([
    "review",
    "person_list",
    "sheba_deviations",
    "thresholds",
    "compare",
    "mostamari_overlap",
    "cancel-calc",
  ]);

  if (!(await labWritesEnabled()) && !readOnlyActions.has(action)) {
    return NextResponse.json(
      {
        ok: false,
        message:
          "نوشتن/محاسبه روی این دیتابیس فعال نیست — lab را انتخاب کنید یا روی تولید (155) دسترسی نوشتن را روشن کنید",
      },
      { status: 403 },
    );
  }

  const access = await getEffectiveAccess(user.username, user.role);

  try {
    switch (action) {
      case "create": {
        if (!access.canCreate) {
          return forbidden("ایجاد تراکنش برای این کاربر مجاز نیست");
        }
        const supplyIds = [
          ...new Set(
            (
              Array.isArray(body.supplyLocationIds) && body.supplyLocationIds.length
                ? body.supplyLocationIds
                : [body.supplyLocationId]
            )
              .map((n) => Number(n))
              .filter((n) => Number.isFinite(n) && n > 0),
          ),
        ];
        const supply = supplyIds[0] || 0;
        for (const id of supplyIds) {
          if (!canUseSupply(access, id)) {
            return forbidden("این نوع تراکنش برای شما مجاز نیست");
          }
        }
        try {
          await assertYaraneCreateAllowed(supplyIds);
        } catch (err) {
          return NextResponse.json(
            {
              ok: false,
              message: err instanceof Error ? err.message : String(err),
            },
            { status: 400 },
          );
        }
        const result = await labCreateYaraneTransaction({
          title: String(body.title || ""),
          date: String(body.date || ""),
          registrar: user.username,
          description: body.description,
          supplyLocationId: supply || undefined,
        });
        return NextResponse.json({
          ok: true,
          db: getDbTarget(),
          labWrites: await labWritesEnabled(),
          by: user.username,
          result,
        });
      }
      case "cancel-calc": {
        const trId = Number(body.trId);
        const { requestCalcCancel } = await import("@/lib/lab/calc-cancel");
        requestCalcCancel(trId);
        return NextResponse.json({
          ok: true,
          message: "محاسبه متوقف شد",
        });
      }
      case "calculate": {
        const trId = Number(body.trId);
        const supplyIds = [
          ...new Set(
            (
              Array.isArray(body.supplyLocationIds) && body.supplyLocationIds.length
                ? body.supplyLocationIds
                : [body.supplyLocationId]
            )
              .map((n) => Number(n))
              .filter((n) => Number.isFinite(n) && n > 0),
          ),
        ];
        if (!supplyIds.length) {
          return NextResponse.json(
            { ok: false, message: "کد محل تأمین اعتبار نامعتبر است" },
            { status: 400 },
          );
        }
        for (const supply of supplyIds) {
          if (!isKnownYaraneSupply(supply)) {
            return NextResponse.json(
              { ok: false, message: `کد محل تأمین اعتبار نامعتبر است: ${supply}` },
              { status: 400 },
            );
          }
          if (!canUseSupply(access, supply)) {
            return forbidden(`این نوع تراکنش برای شما مجاز نیست: #${supply}`);
          }
        }
        const result = await labCalculateYarane(trId, supplyIds);
        clearYaraneDeviationCache(trId);
        return NextResponse.json({
          ok: true,
          db: getDbTarget(),
          labWrites: await labWritesEnabled(),
          by: user.username,
          result,
        });
      }
      case "review": {
        const result = await labReviewYarane(Number(body.trId), {
          page: body.page,
          pageSize: body.pageSize ?? 15,
          includeSample: body.includeSample !== false,
        });
        return NextResponse.json({
          ok: true,
          db: getDbTarget(),
          labWrites: await labWritesEnabled(),
          result,
        });
      }
      case "sheba_deviations": {
        const page = body.page ?? 1;
        const result = await labYaraneShebaDeviations(Number(body.trId), {
          page,
          pageSize: body.pageSize ?? 5,
          sayahLimit: body.sayahLimit,
          // Page changes reuse cache; explicit button can force refresh.
          refreshSayah:
            typeof body.refreshSayah === "boolean"
              ? body.refreshSayah
              : page === 1,
        });
        return NextResponse.json({
          ok: true,
          db: getDbTarget(),
          labWrites: await labWritesEnabled(),
          result,
        });
      }
      case "mostamari_overlap": {
        if (!canUseSupply(access, 2)) {
          return forbidden("این نوع تراکنش برای شما مجاز نیست");
        }
        if (access.allowedMostamariIds !== null) {
          const { MOSTAMARI_TYPES } = await import("@/lib/mostamari/types");
          const allowed = MOSTAMARI_TYPES.some(
            (t) =>
              [37, 40, 43].includes(Number(t.supplyLocationId)) &&
              access.allowedMostamariIds!.includes(t.id),
          );
          if (!allowed) {
            return forbidden("دسترسی مستمری برای این گزارش کافی نیست");
          }
        }
        const { listYaraneMostamariOverlap } = await import(
          "@/lib/lab/yarane-mostamari-overlap"
        );
        const result = await listYaraneMostamariOverlap(Number(body.trId), {
          page: body.page,
          pageSize: body.pageSize ?? 10,
        });
        return NextResponse.json({
          ok: true,
          db: getDbTarget(),
          labWrites: await labWritesEnabled(),
          result,
        });
      }
      case "person_list": {
        const result = await labYaranePersonList(Number(body.trId), {
          page: body.page,
          pageSize: body.pageSize ?? 25,
          ibnScope:
            body.ibnScope === "with-ibn" || body.ibnScope === "without-ibn"
              ? body.ibnScope
              : "all",
          excludeMoheb: body.excludeMoheb === true || body.excludeMoheb === "1",
        });
        return NextResponse.json({
          ok: true,
          db: getDbTarget(),
          labWrites: await labWritesEnabled(),
          result,
        });
      }
      case "thresholds": {
        const supply = Number(body.supplyLocationId);
        if (!isKnownYaraneSupply(supply)) {
          return NextResponse.json(
            { ok: false, message: "کد محل تأمین اعتبار نامعتبر است" },
            { status: 400 },
          );
        }
        if (!canUseSupply(access, supply)) {
          return forbidden("این نوع تراکنش برای شما مجاز نیست");
        }
        const result = await labYaraneThresholds(supply, {
          page: body.page,
          pageSize: body.pageSize ?? 25,
        });
        return NextResponse.json({
          ok: true,
          db: getDbTarget(),
          labWrites: await labWritesEnabled(),
          result,
        });
      }
      case "approve": {
        if (!access.canApprove) {
          return forbidden("تایید برای این کاربر مجاز نیست");
        }
        const sayahGateOk = body.sayahGateOk === true;
        const sayahAdminSkip = body.sayahAdminSkip === true && access.role === "admin";
        if (!sayahGateOk && !sayahAdminSkip) {
          return NextResponse.json(
            {
              ok: false,
              message:
                "قبل از تایید باید تطبیق شبا (سیاح) برای مراکز این تراکنش انجام و بدون مغایرت باشد",
            },
            { status: 400 },
          );
        }
        const result = await labApproveYarane(Number(body.trId));
        return NextResponse.json({
          ok: true,
          db: getDbTarget(),
          labWrites: await labWritesEnabled(),
          by: user.username,
          result,
        });
      }
      case "cancel": {
        const cancelTrId = Number(body.trId);
        const written = await yaraneTransactionWrittenToMain(cancelTrId);
        if (written && access.role !== "admin") {
          return forbidden(
            "پس از تایید و نوشتن در جدول اصلی فقط ادمین می‌تواند تراکنش را لغو کند",
          );
        }
        if (!written && access.role !== "admin" && !access.canCancel) {
          return forbidden("لغو پیش‌نویس برای این کاربر مجاز نیست");
        }
        const result = await labCancelYaraneTransaction(cancelTrId, {
          deleteHeader: body.deleteHeader !== false,
        });
        return NextResponse.json({
          ok: true,
          db: getDbTarget(),
          labWrites: await labWritesEnabled(),
          by: user.username,
          result,
        });
      }
      default:
        return NextResponse.json(
          {
            ok: false,
            message:
              "action: create | calculate | review | person_list | thresholds | approve | cancel",
          },
          { status: 400 },
        );
    }
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        message: err instanceof Error ? err.message : String(err),
        db: getDbTarget(),
      },
      { status: 500 },
    );
  }
}
