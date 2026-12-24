import { WIZARD_STEPS, type WizardStepId } from "@/lib/wizard/yarane-types";
import {
  MOSTAMARI_STEP_CATALOG,
  type MostamariStepId,
} from "@/lib/mostamari/types";

export type StepFamily = "yarane" | "mostamari";
export type StepAccessMode = "read" | "write";
export type TrxStepKind = "read" | "write" | "create" | "update" | "delete" | "status";
export type StepRightId =
  | "canCreate"
  | "canApprove"
  | "canDownloadDiskette"
  | "canDownloadDraft"
  | "canObserve"
  | "canCancel";

export const STEP_RIGHTS: Array<{ id: StepRightId; label: string }> = [
  { id: "canCreate", label: "ایجاد" },
  { id: "canApprove", label: "تایید" },
  { id: "canDownloadDiskette", label: "دانلود دیسکت" },
  { id: "canDownloadDraft", label: "دانلود پیش‌نویس" },
  { id: "canObserve", label: "مشاهده" },
  { id: "canCancel", label: "لغو پیش‌نویس" },
];

export type StepActionDef = {
  id: string;
  label: string;
  mode: StepAccessMode;
  kind: TrxStepKind;
};

export type StepDef = {
  id: string;
  label: string;
  actions: StepActionDef[];
  rights: StepRightId[];
};

const read = (id: string, label: string): StepActionDef => ({
  id,
  label,
  mode: "read",
  kind: "read",
});
const write = (
  id: string,
  label: string,
  kind: TrxStepKind = "write",
): StepActionDef => ({
  id,
  label,
  mode: "write",
  kind,
});

const observeCancel: StepRightId[] = ["canObserve", "canCancel"];

export const YARANE_STEP_DEFS: StepDef[] = [
  {
    id: "family",
    label: "خانواده دیسکت",
    actions: [read("open", "باز کردن مرحله")],
    rights: ["canObserve"],
  },
  {
    id: "type",
    label: "محل تأمین اعتبار",
    actions: [
      read("open", "باز کردن مرحله"),
      write("create", "ایجاد تراکنش", "create"),
    ],
    rights: ["canCreate", "canObserve", "canCancel"],
  },
  {
    id: "shebaPreprocess",
    label: "پیش‌پردازش شبا و شناسه",
    actions: [
      read("load", "خواندن نتیجه ذخیره‌شده"),
      read("scan", "بررسی پیش‌پردازش"),
      write("save", "ذخیره پیش‌پردازش", "update"),
    ],
    rights: observeCancel,
  },
  {
    id: "sayahMatch",
    label: "تطبیق شبا",
    actions: [
      read("load", "خواندن نتیجه سیاح"),
      read("count", "شمارش مراکز"),
      write("batch", "استعلام سیاح", "update"),
      write("retry", "تلاش دوباره سیاح", "update"),
      write("save", "ذخیره تطبیق شبا", "update"),
    ],
    rights: observeCancel,
  },
  {
    id: "calculate",
    label: "محاسبه پیش‌نویس",
    actions: [
      write("calculate", "محاسبه پیش‌نویس", "update"),
      write("cancel-calc", "توقف محاسبه", "update"),
    ],
    rights: observeCancel,
  },
  {
    id: "report",
    label: "گزارش پیش‌نویس",
    actions: [
      read("review", "خواندن پیش‌نویس"),
      read("compare", "مقایسه محاسبه"),
      read("person_list", "لیست افراد پیش‌نویس"),
      read("sheba_deviations", "مغایرت شبا"),
      read("thresholds", "آستانه مبلغ"),
      read("mostamari_overlap", "همپوشانی مستمری"),
    ],
    rights: observeCancel,
  },
  {
    id: "moheb",
    label: "سامانه محب",
    actions: [
      read("state", "خواندن برگشتی محب"),
      read("export", "دانلود دیسکت محب"),
      write("upload", "بارگذاری فایل محب", "update"),
      write("return-row", "تایید یا حذف برگشتی", "update"),
      write("havaleh", "ارسال حواله محب", "update"),
      write("exclude-live", "حذف خطای محب از پرداخت", "update"),
    ],
    rights: [
      "canApprove",
      "canDownloadDiskette",
      "canDownloadDraft",
      "canObserve",
      "canCancel",
    ],
  },
  {
    id: "zihesab",
    label: "تایید ذی‌حساب",
    actions: [
      read("owners", "خواندن مسئولان"),
      write("zihesab-approve", "تایید ذی‌حساب", "update"),
    ],
    rights: ["canApprove", "canObserve"],
  },
  {
    id: "letterSend",
    label: "ارسال نامه",
    actions: [read("letter", "دانلود نامه"), read("export", "دانلود دیسکت")],
    rights: ["canDownloadDiskette", "canObserve"],
  },
  {
    id: "readyPay",
    label: "آماده پرداخت",
    actions: [read("export", "دانلود دیسکت پرداخت")],
    rights: ["canDownloadDiskette", "canObserve"],
  },
];

const MOSTAMARI_FILTER_IDS: MostamariStepId[] = [
  "family",
  "type",
  "shebaPreprocess",
  "sayahMatch",
  "calculate",
  "report",
  "ibn",
  "moheb",
  "zihesab",
  "letterSend",
  "readyPay",
];

const MOSTAMARI_STEP_RIGHTS: Record<string, StepRightId[]> = {
  family: ["canObserve"],
  type: ["canCreate", "canObserve", "canCancel"],
  shebaPreprocess: observeCancel,
  sayahMatch: observeCancel,
  calculate: observeCancel,
  report: observeCancel,
  ibn: observeCancel,
  moheb: [
    "canApprove",
    "canDownloadDiskette",
    "canDownloadDraft",
    "canObserve",
    "canCancel",
  ],
  zihesab: ["canApprove", "canObserve"],
  letterSend: ["canDownloadDiskette", "canObserve"],
  readyPay: ["canDownloadDiskette", "canObserve"],
};

export const MOSTAMARI_STEP_DEFS: StepDef[] = MOSTAMARI_FILTER_IDS.map((id) => {
  const label = MOSTAMARI_STEP_CATALOG[id].label;
  const rights = MOSTAMARI_STEP_RIGHTS[id] || ["canObserve"];
  if (id === "type") {
    return {
      id,
      label,
      rights,
      actions: [
        read("open", "باز کردن مرحله"),
        write("create", "ایجاد تراکنش", "create"),
      ],
    };
  }
  if (id === "shebaPreprocess") {
    return {
      id,
      label,
      rights,
      actions: [
        read("load", "خواندن نتیجه ذخیره‌شده"),
        read("scan", "بررسی پیش‌پردازش"),
        write("save", "ذخیره پیش‌پردازش", "update"),
      ],
    };
  }
  if (id === "sayahMatch") {
    return {
      id,
      label,
      rights,
      actions: [
        read("load", "خواندن نتیجه سیاح"),
        write("scan", "استعلام سیاح", "update"),
        write("save", "ذخیره تطبیق شبا", "update"),
      ],
    };
  }
  if (id === "calculate") {
    return {
      id,
      label,
      rights,
      actions: [
        write("calculate", "محاسبه", "update"),
        write("cancel-calc", "توقف محاسبه", "update"),
      ],
    };
  }
  if (id === "report" || id === "ibn") {
    return {
      id,
      label,
      rights,
      actions: [read("review", "خواندن مرحله")],
    };
  }
  if (id === "letterSend" || id === "readyPay") {
    return {
      id,
      label,
      rights,
      actions: [read("letter", "دانلود نامه"), read("export", "دانلود دیسکت")],
    };
  }
  if (id === "moheb") {
    return {
      id,
      label,
      rights,
      actions: [
        read("state", "خواندن برگشتی محب"),
        read("export", "دانلود دیسکت محب"),
        write("upload", "بارگذاری فایل محب", "update"),
        write("return-row", "تایید یا حذف برگشتی", "update"),
        write("approve", "نوشتن جدول اصلی", "update"),
      ],
    };
  }
  if (id === "zihesab") {
    return {
      id,
      label,
      rights,
      actions: [
        read("owners", "خواندن مسئولان"),
        write("zihesab-approve", "تایید ذی‌حساب", "update"),
      ],
    };
  }
  return {
    id,
    label,
    rights,
    actions: [read("open", "باز کردن مرحله")],
  };
});

export function stepDefsFor(family: StepFamily): StepDef[] {
  return family === "mostamari" ? MOSTAMARI_STEP_DEFS : YARANE_STEP_DEFS;
}

export function stepLabel(family: StepFamily, stepId: string): string {
  return stepDefsFor(family).find((step) => step.id === stepId)?.label || stepId;
}

export function isKnownStep(family: StepFamily, stepId: string): boolean {
  return stepDefsFor(family).some((step) => step.id === stepId);
}

export function firstGrantedStep(
  family: StepFamily,
  stepIds: string[],
): string {
  const wanted = new Set(stepIds);
  return stepDefsFor(family).find((step) => wanted.has(step.id))?.id || "";
}

export function stepHasRight(
  family: StepFamily,
  stepId: string,
  right: StepRightId,
): boolean {
  return !!stepDefsFor(family)
    .find((step) => step.id === stepId)
    ?.rights.includes(right);
}

export function yaraneActionStep(action: string): WizardStepId | "cancel" {
  switch (action) {
    case "create":
      return "type";
    case "calculate":
    case "cancel-calc":
      return "calculate";
    case "review":
    case "person_list":
    case "sheba_deviations":
    case "thresholds":
    case "mostamari_overlap":
    case "compare":
      return "report";
    case "approve":
      return "moheb";
    case "zihesab-approve":
    case "zihesab-owners":
      return "zihesab";
    case "cancel":
      return "cancel";
    default:
      return "report";
  }
}
