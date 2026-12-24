import {
  ICF_ASSESSMENT_FORM_EN,
  ICF_ASSESSMENT_FORM_FA,
  ICF_COMMISSION_FORM_EN,
  ICF_COMMISSION_FORM_FA,
} from "./icf-forms";
import type { WorkflowDef } from "./types";

/** Commission referral workflow extracted from ICF guide FAQ (ICF-030…038). */
export const ICF_COMMISSION_WORKFLOW_FA: WorkflowDef = {
  id: "icf-commission-workflow",
  title: "گردش‌کار کمیسیون‌های پزشکی ICF",
  source: "FAQ/ICF_FAQ_FA.json · راهنمای کمیسیون‌های پزشکی",
  form: ICF_COMMISSION_FORM_FA,
  faqIds: ["ICF-WF-001", "ICF-036", "ICF-037", "ICF-038"],
  triggers: [
    "گردش کار",
    "گردش‌کار",
    "ورکفلو",
    "workflow",
    "فرآیند کمیسیون",
    "فرایند کمیسیون",
    "مراحل کمیسیون",
    "ارجاع کمیسیون",
    "چارت کمیسیون",
    "نمودار کمیسیون",
    "کمیسیون شهرستان",
    "کمیسیون استان",
    "کمیسیون کشوری",
  ],
  steps: [
    {
      id: "intake",
      title: "تشکیل پرونده و مدارک",
      detail: "جمع‌آوری مدارک پزشکی و توانبخشی برای بررسی نوع و شدت معلولیت",
    },
    {
      id: "county",
      title: "کمیسیون شهرستان",
      detail:
        "بررسی پرونده، کنترل ارجاع به متخصص، ارزیابی نوع/شدت و ثبت در فرم",
    },
    {
      id: "province",
      title: "کمیسیون استان",
      detail:
        "رسیدگی به اعتراض‌ها، نظارت بر شهرستان، ارجاع پرونده‌های تخصصی به کشور",
    },
    {
      id: "national",
      title: "کمیسیون کشوری",
      detail:
        "بررسی ارجاع‌های استانی، نظارت، رسیدگی به شکایت، بازنگری دستورالعمل و آموزش",
    },
    {
      id: "decision",
      title: "تصمیم / ابلاغ",
      detail: "ثبت نتیجه تعیین نوع و شدت معلولیت بر اساس چارچوب ICF",
    },
  ],
  edges: [
    { from: "intake", to: "county" },
    { from: "county", to: "province", label: "اعتراض / غیرقابل تصمیم" },
    { from: "province", to: "national", label: "ارجاع تخصصی" },
    { from: "county", to: "decision", label: "تصمیم قطعی" },
    { from: "province", to: "decision", label: "تصمیم پس از اعتراض" },
    { from: "national", to: "decision" },
  ],
};

export const ICF_COMMISSION_WORKFLOW_EN: WorkflowDef = {
  id: "icf-commission-workflow",
  title: "ICF medical commission workflow",
  source: "FAQ/ICF_FAQ.json · Medical commission guide",
  form: ICF_COMMISSION_FORM_EN,
  faqIds: ["ICF-WF-001", "ICF-036", "ICF-037", "ICF-038"],
  triggers: [
    "workflow",
    "process flow",
    "commission process",
    "commission workflow",
    "referral flow",
    "chart",
    "flowchart",
    "county commission",
    "provincial commission",
    "national commission",
  ],
  steps: [
    {
      id: "intake",
      title: "Case & documents",
      detail: "Collect medical/rehab documents for disability type & severity",
    },
    {
      id: "county",
      title: "County commission",
      detail: "Review file, specialist referral check, assess type/severity, record form",
    },
    {
      id: "province",
      title: "Provincial commission",
      detail: "Handle appeals, supervise counties, escalate specialized cases",
    },
    {
      id: "national",
      title: "National commission",
      detail: "Review provincial referrals, supervise, complaints, guidance & training",
    },
    {
      id: "decision",
      title: "Decision / notification",
      detail: "Record disability type & severity using the ICF framework",
    },
  ],
  edges: [
    { from: "intake", to: "county" },
    { from: "county", to: "province", label: "Appeal / undecidable" },
    { from: "province", to: "national", label: "Specialized referral" },
    { from: "county", to: "decision", label: "Final decision" },
    { from: "province", to: "decision", label: "Post-appeal decision" },
    { from: "national", to: "decision" },
  ],
};

/** ICF conceptual assessment path (from guide components). */
export const ICF_ASSESSMENT_WORKFLOW_FA: WorkflowDef = {
  id: "icf-assessment-workflow",
  title: "چارچوب ارزیابی ICF",
  source: "FAQ/ICF_FAQ_FA.json · مؤلفه‌های ICF",
  form: ICF_ASSESSMENT_FORM_FA,
  faqIds: ["ICF-WF-002", "ICF-010", "ICF-031"],
  triggers: [
    "چارچوب ارزیابی",
    "ارزیابی icf",
    "مؤلفه‌های icf",
    "مراحل ارزیابی",
    "گردش کار ارزیابی",
  ],
  steps: [
    { id: "health", title: "وضعیت سلامت", detail: "بیماری / اختلال / آسیب زمینه‌ای" },
    {
      id: "body",
      title: "ساختار و عملکرد بدن",
      detail: "کدهای s و b — آسیب‌های ساختاری و فیزیولوژیک",
    },
    {
      id: "activity",
      title: "فعالیت",
      detail: "ظرفیت و عملکرد در تکالیف روزمره (d)",
    },
    {
      id: "participation",
      title: "مشارکت",
      detail: "حضور در موقعیت‌های زندگی و اجتماع",
    },
    {
      id: "env",
      title: "عوامل محیطی",
      detail: "تسهیل‌گر یا مانع (e) — کدگذاری الزامی نیست اما مفید است",
    },
    {
      id: "severity",
      title: "تعیین نوع و شدت معلولیت",
      detail: "جمع‌بندی آسیب‌ها + محدودیت فعالیت/مشارکت",
    },
  ],
  edges: [
    { from: "health", to: "body" },
    { from: "body", to: "activity" },
    { from: "activity", to: "participation" },
    { from: "participation", to: "env" },
    { from: "env", to: "severity" },
  ],
};

export const ICF_ASSESSMENT_WORKFLOW_EN: WorkflowDef = {
  id: "icf-assessment-workflow",
  title: "ICF assessment framework",
  source: "FAQ/ICF_FAQ.json · ICF components",
  form: ICF_ASSESSMENT_FORM_EN,
  faqIds: ["ICF-WF-002", "ICF-010", "ICF-031"],
  triggers: [
    "assessment framework",
    "icf assessment",
    "icf components",
    "evaluation steps",
    "assessment workflow",
  ],
  steps: [
    { id: "health", title: "Health condition", detail: "Disease / disorder / injury" },
    {
      id: "body",
      title: "Body structure & function",
      detail: "s and b codes — structural & physiological impairments",
    },
    {
      id: "activity",
      title: "Activity",
      detail: "Capacity and performance in daily tasks (d)",
    },
    {
      id: "participation",
      title: "Participation",
      detail: "Involvement in life situations",
    },
    {
      id: "env",
      title: "Environmental factors",
      detail: "Facilitators or barriers (e)",
    },
    {
      id: "severity",
      title: "Type & severity",
      detail: "Combine impairments with activity/participation limits",
    },
  ],
  edges: [
    { from: "health", to: "body" },
    { from: "body", to: "activity" },
    { from: "activity", to: "participation" },
    { from: "participation", to: "env" },
    { from: "env", to: "severity" },
  ],
};
