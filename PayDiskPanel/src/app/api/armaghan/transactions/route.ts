import { NextResponse } from "next/server";
import { getEffectiveAccess } from "@/lib/auth/access";
import { getSessionUser, unauthorized } from "@/lib/auth/http";
import { listArmaghanTransactions } from "@/lib/armaghan/inspect";
import { listMostamariTransactions } from "@/lib/armaghan/mostamari-list";
import {
  ensureActiveTarget,
  getActiveDbLabel,
  getDbMode,
  getDbTarget,
} from "@/lib/db/pool";
import { labWritesEnabled } from "@/lib/lab/writes";
import {
  currentStepsFor,
  ensureRecentTrxStepStatuses,
  listTransactionIdsForStep,
} from "@/lib/lab/trx-steps";
import { isKnownStep, stepLabel, type StepFamily } from "@/lib/wizard/step-actions";

export async function GET(req: Request) {
  const user = await getSessionUser();
  if (!user) return unauthorized();

  const url = new URL(req.url);
  try {
    const familyRawEarly = (url.searchParams.get("family") || "yarane").toLowerCase();
    const familyEarly: StepFamily = familyRawEarly === "mostamari" ? "mostamari" : "yarane";
    const statusRaw = (url.searchParams.get("status") || "").trim();
    const status =
      statusRaw === "draft" || statusRaw === "approved" ? statusRaw : "";
    const stepFilter = isKnownStep(familyEarly, statusRaw) ? statusRaw : "";
    const approvedFlag =
      url.searchParams.get("approved") === "1" ||
      url.searchParams.get("approvedOnly") === "1";
    const draftOnly = status === "draft";
    const approvedOnly =
      !draftOnly && !stepFilter && (status === "approved" || approvedFlag);
    let transactionIds: number[] | null = null;
    if (stepFilter) {
      await ensureRecentTrxStepStatuses();
      transactionIds = await listTransactionIdsForStep(familyEarly, stepFilter);
    } else {
      void ensureRecentTrxStepStatuses().catch(() => undefined);
    }
    const tri = (key: string) => {
      const v = (url.searchParams.get(key) || "").toLowerCase();
      return v === "yes" || v === "no" ? v : "";
    };
    await ensureActiveTarget();
    const access = await getEffectiveAccess(user.username, user.role);
    const familyRaw = (url.searchParams.get("family") || "yarane").toLowerCase();
    const family = familyRaw === "mostamari" ? "mostamari" : "yarane";

    // status owns Key2/acceptance; ignore overlapping hasPeopleList
    const hasPeopleList =
      draftOnly || approvedOnly ? ("" as const) : tri("hasPeopleList");

    const common = {
      q: url.searchParams.get("q") || "",
      page: Number(url.searchParams.get("page") || 1),
      pageSize: Number(url.searchParams.get("pageSize") || 10),
      approvedOnly,
      draftOnly,
      dateFrom: url.searchParams.get("dateFrom") || null,
      dateTo: url.searchParams.get("dateTo") || null,
      hasBank: tri("hasBank") as "" | "yes" | "no",
      hasPeopleList: hasPeopleList as "" | "yes" | "no",
      registrar: url.searchParams.get("registrar") || null,
      transactionIds,
    };

    const result =
      family === "mostamari"
        ? await (() => {
            const requested = (url.searchParams.get("mostamariTypeIds") || "")
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean);
            const allowed = access.allowedMostamariIds;
            const typeIds =
              allowed == null
                ? requested
                : requested.length
                  ? requested.filter((id) => allowed.includes(id))
                  : allowed;
            if (Array.isArray(allowed) && allowed.length === 0) {
              return Promise.resolve({
                items: [],
                total: 0,
                page: common.page,
                pageSize: common.pageSize,
                totalPages: 1,
              });
            }
            if (Array.isArray(allowed) && requested.length && typeIds.length === 0) {
              return Promise.resolve({
                items: [],
                total: 0,
                page: common.page,
                pageSize: common.pageSize,
                totalPages: 1,
              });
            }
            return listMostamariTransactions({
              ...common,
              typeIds,
              // Non-admin type ACL filters by Ky — keep this user's Ky=NULL drafts.
              draftOwnerUserId:
                Array.isArray(allowed) && allowed.length > 0
                  ? user.username
                  : null,
            });
          })()
        : await (() => {
            const supplyLocationIds = [
              ...new Set(
                (
                  url.searchParams.get("supplyLocationIds") ||
                  url.searchParams.get("supplyLocationId") ||
                  ""
                )
                  .split(",")
                  .map((s) => Number(s.trim()))
                  .filter((n) => Number.isFinite(n) && n > 0)
                  .map((n) => Math.trunc(n)),
              ),
            ];
            return listArmaghanTransactions({
              ...common,
              allowedSupplyIds: access.allowedSupplyIds,
              supplyLocationIds: supplyLocationIds.length
                ? supplyLocationIds
                : null,
              // Non-admin type ACL: keep this user's Key2-empty drafts visible
              // (Description is "#id · …", Key1 stays NULL until bank flow).
              draftOwnerUserId:
                Array.isArray(access.allowedSupplyIds) &&
                access.allowedSupplyIds.length > 0
                  ? user.username
                  : null,
            });
          })();

    const steps = await currentStepsFor(
      family,
      result.items.map((item) => Number(item.Id)),
    ).catch(() => new Map<number, string>());
    const items = result.items.map((item) => {
      const currentStep = steps.get(Number(item.Id)) || "";
      return {
        ...item,
        currentStep,
        currentStepLabel: currentStep ? stepLabel(family, currentStep) : "",
      };
    });

    return NextResponse.json({
      ok: true,
      family,
      db: getDbTarget(),
      dbLabel: getActiveDbLabel(),
      mode: getDbMode(),
      readonly: !(await labWritesEnabled()),
      labWrites: await labWritesEnabled(),
      ...result,
      items,
    });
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
