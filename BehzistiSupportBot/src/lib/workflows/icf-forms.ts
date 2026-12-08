import type { WorkflowForm } from "./types";

/** Commission intake form fields from ICF FAQ (ICF-026…038, severity table). */
export const ICF_COMMISSION_FORM_FA: WorkflowForm = {
  id: "icf-commission-form",
  title: "فرم کمیسیون پزشکی ICF",
  description:
    "بر اساس راهنمای کمیسیون‌های پزشکی تشخیص نوع و تعیین شدت معلولیت (فایل‌های بارگذاری‌شده).",
  startLabel: "شروع",
  nextLabel: "بعدی",
  backLabel: "قبلی",
  submitLabel: "ثبت نتیجه",
  doneTitle: "فرم تکمیل شد",
  doneMessage:
    "اطلاعات مطابق مراحل گردش‌کار ICF ثبت شد (نمایش آزمایشی در چت؛ ارسال به سامانه کمیسیون جداگانه است).",
  pages: [
    {
      stepId: "intake",
      title: "تشکیل پرونده و مدارک",
      description: "مدارک پزشکی باید پیش از طرح پرونده توسط پزشک تهیه شده باشد.",
      fields: [
        {
          id: "fullName",
          label: "نام و نام خانوادگی متقاضی",
          type: "text",
          required: true,
          placeholder: "مثال: علی رضایی",
        },
        {
          id: "nationalId",
          label: "کد ملی",
          type: "text",
          required: true,
          placeholder: "۱۰ رقم",
        },
        {
          id: "healthCondition",
          label: "وضعیت سلامت / تشخیص پزشکی ثبت‌شده",
          type: "textarea",
          required: true,
          help: "تشخیص بیماری زمینه‌ای بر عهده کمیسیون نیست؛ از مدارک پزشک استفاده شود.",
          placeholder: "خلاصه تشخیص و تاریخ مدارک",
        },
        {
          id: "documentsReady",
          label: "مدارک پزشکی و توانبخشی تکمیل شده است",
          type: "checkbox",
          required: true,
        },
      ],
    },
    {
      stepId: "county",
      title: "کمیسیون شهرستان",
      description:
        "بررسی پرونده، کنترل ارجاع متخصص، ارزیابی و ثبت نوع/شدت در فرم.",
      fields: [
        {
          id: "specialistReferralChecked",
          label: "مراجعه به پزشک متخصص کنترل شد",
          type: "checkbox",
        },
        {
          id: "disabilityType",
          label: "نوع معلولیت (جدول راهنما)",
          type: "select",
          required: true,
          options: [
            { value: "11", label: "۱۱ — اختلالات هوشی (ID)" },
            { value: "12", label: "۱۲ — اختلالات عصب‌رشدی (NDD)" },
            { value: "13", label: "۱۳ — اختلالات سایکوتیک (PD)" },
            { value: "14", label: "۱۴ — اختلالات عصب‌شناختی (NCD)" },
            { value: "21", label: "۲۱ — اختلال بینایی (VI)" },
            { value: "22", label: "۲۲ — اختلال شنوایی (HI)" },
            { value: "30", label: "۳۰ — صوت و گفتار (V&S)" },
            { value: "71", label: "۷۱ — اسکلتی‌ـ‌عضلانی (MS)" },
            { value: "72", label: "۷۲ — عصبی‌ـ‌اسکلتی‌ـ‌عضلانی (NMS)" },
          ],
        },
        {
          id: "impairmentNotes",
          label: "میزان آسیب ساختار/عملکرد بدن",
          type: "textarea",
          placeholder: "خلاصه آسیب‌های s / b",
        },
        {
          id: "activityLimits",
          label: "محدودیت فعالیت و مشارکت",
          type: "textarea",
          placeholder: "ظرفیت، عملکرد روزمره و مشارکت اجتماعی",
        },
        {
          id: "severity",
          label: "شدت معلولیت",
          type: "select",
          required: true,
          options: [
            { value: "mild", label: "خفیف" },
            { value: "moderate", label: "متوسط" },
            { value: "severe", label: "شدید" },
            { value: "very_severe", label: "خیلی شدید" },
          ],
        },
        {
          id: "countyDecision",
          label: "نتیجه کمیسیون شهرستان",
          type: "select",
          required: true,
          options: [
            { value: "final", label: "تصمیم قطعی" },
            { value: "appeal", label: "اعتراض / غیرقابل تصمیم → استان" },
          ],
        },
      ],
    },
    {
      stepId: "province",
      title: "کمیسیون استان",
      description: "اعتراض‌ها، نظارت بر شهرستان، ارجاع تخصصی به کشور.",
      fields: [
        {
          id: "provinceAction",
          label: "اقدام استان",
          type: "select",
          options: [
            { value: "decide", label: "تصمیم پس از اعتراض" },
            { value: "escalate", label: "ارجاع تخصصی به کمیسیون کشوری" },
            { value: "skip", label: "نیاز نیست (تصمیم در شهرستان)" },
          ],
        },
        {
          id: "provinceNotes",
          label: "دلایل / شرح رسیدگی استان",
          type: "textarea",
        },
      ],
    },
    {
      stepId: "national",
      title: "کمیسیون کشوری",
      description: "ارجاع‌های استانی، نظارت، شکایت، بازنگری دستورالعمل.",
      fields: [
        {
          id: "nationalNeeded",
          label: "پرونده به کمیسیون کشوری ارجاع شده است",
          type: "checkbox",
        },
        {
          id: "nationalNotes",
          label: "نتیجه / توضیحات کمیسیون کشوری",
          type: "textarea",
        },
      ],
    },
    {
      stepId: "decision",
      title: "تصمیم / ابلاغ",
      description: "ثبت نهایی نوع و شدت بر اساس چارچوب ICF.",
      fields: [
        {
          id: "finalTypeSeverity",
          label: "خلاصه ابلاغ (نوع و شدت)",
          type: "textarea",
          required: true,
          placeholder: "مثلاً: اختلال شنوایی (۲۲) — شدت متوسط",
        },
        {
          id: "notifyApplicant",
          label: "نتیجه به متقاضی ابلاغ شود",
          type: "checkbox",
        },
      ],
    },
  ],
};

export const ICF_COMMISSION_FORM_EN: WorkflowForm = {
  id: "icf-commission-form",
  title: "ICF medical commission form",
  description:
    "Based on the uploaded medical commission guide for disability type & severity.",
  startLabel: "Start",
  nextLabel: "Next",
  backLabel: "Back",
  submitLabel: "Submit",
  doneTitle: "Form completed",
  doneMessage:
    "Values were captured along the ICF workflow steps (demo in chat; not sent to a live commission system).",
  pages: [
    {
      stepId: "intake",
      title: "Case & documents",
      description: "Medical diagnosis must be prepared by physicians before the case.",
      fields: [
        {
          id: "fullName",
          label: "Applicant full name",
          type: "text",
          required: true,
        },
        {
          id: "nationalId",
          label: "National ID",
          type: "text",
          required: true,
        },
        {
          id: "healthCondition",
          label: "Health condition / recorded medical diagnosis",
          type: "textarea",
          required: true,
          help: "Underlying disease diagnosis is not the commission’s role.",
        },
        {
          id: "documentsReady",
          label: "Medical & rehab documents are complete",
          type: "checkbox",
          required: true,
        },
      ],
    },
    {
      stepId: "county",
      title: "County commission",
      fields: [
        {
          id: "specialistReferralChecked",
          label: "Specialist referral verified",
          type: "checkbox",
        },
        {
          id: "disabilityType",
          label: "Disability type (guide table)",
          type: "select",
          required: true,
          options: [
            { value: "11", label: "11 — Intellectual (ID)" },
            { value: "12", label: "12 — Neurodevelopmental (NDD)" },
            { value: "13", label: "13 — Psychotic (PD)" },
            { value: "14", label: "14 — Neurocognitive (NCD)" },
            { value: "21", label: "21 — Vision (VI)" },
            { value: "22", label: "22 — Hearing (HI)" },
            { value: "30", label: "30 — Voice & speech (V&S)" },
            { value: "71", label: "71 — Musculoskeletal (MS)" },
            { value: "72", label: "72 — Neuromusculoskeletal (NMS)" },
          ],
        },
        {
          id: "impairmentNotes",
          label: "Body structure/function impairment",
          type: "textarea",
        },
        {
          id: "activityLimits",
          label: "Activity & participation limits",
          type: "textarea",
        },
        {
          id: "severity",
          label: "Severity",
          type: "select",
          required: true,
          options: [
            { value: "mild", label: "Mild" },
            { value: "moderate", label: "Moderate" },
            { value: "severe", label: "Severe" },
            { value: "very_severe", label: "Very severe" },
          ],
        },
        {
          id: "countyDecision",
          label: "County decision",
          type: "select",
          required: true,
          options: [
            { value: "final", label: "Final decision" },
            { value: "appeal", label: "Appeal / undecidable → province" },
          ],
        },
      ],
    },
    {
      stepId: "province",
      title: "Provincial commission",
      fields: [
        {
          id: "provinceAction",
          label: "Province action",
          type: "select",
          options: [
            { value: "decide", label: "Decide after appeal" },
            { value: "escalate", label: "Escalate to national" },
            { value: "skip", label: "Not needed (county decided)" },
          ],
        },
        {
          id: "provinceNotes",
          label: "Province notes / reasons",
          type: "textarea",
        },
      ],
    },
    {
      stepId: "national",
      title: "National commission",
      fields: [
        {
          id: "nationalNeeded",
          label: "Referred to national commission",
          type: "checkbox",
        },
        {
          id: "nationalNotes",
          label: "National commission notes",
          type: "textarea",
        },
      ],
    },
    {
      stepId: "decision",
      title: "Decision / notification",
      fields: [
        {
          id: "finalTypeSeverity",
          label: "Final notice (type & severity)",
          type: "textarea",
          required: true,
        },
        {
          id: "notifyApplicant",
          label: "Notify the applicant",
          type: "checkbox",
        },
      ],
    },
  ],
};

/** Assessment framework form (ICF components from uploaded guide). */
export const ICF_ASSESSMENT_FORM_FA: WorkflowForm = {
  id: "icf-assessment-form",
  title: "فرم ارزیابی بر اساس چارچوب ICF",
  description: "مراحل ارزیابی از فایل راهنمای ICF بارگذاری‌شده.",
  startLabel: "شروع",
  nextLabel: "بعدی",
  backLabel: "قبلی",
  submitLabel: "ثبت ارزیابی",
  doneTitle: "ارزیابی تکمیل شد",
  doneMessage: "خلاصه ارزیابی ICF ثبت شد (نمایش آزمایشی در چت).",
  pages: [
    {
      stepId: "health",
      title: "وضعیت سلامت",
      fields: [
        {
          id: "healthCondition",
          label: "بیماری / اختلال / آسیب زمینه‌ای",
          type: "textarea",
          required: true,
        },
      ],
    },
    {
      stepId: "body",
      title: "ساختار و عملکرد بدن",
      fields: [
        {
          id: "bodyCodes",
          label: "کدهای s / b مرتبط",
          type: "text",
          placeholder: "مثال: b1100، s750",
        },
        {
          id: "bodyNotes",
          label: "توضیح آسیب ساختاری / فیزیولوژیک",
          type: "textarea",
          required: true,
        },
      ],
    },
    {
      stepId: "activity",
      title: "فعالیت",
      fields: [
        {
          id: "activityCodes",
          label: "کدهای d (فعالیت)",
          type: "text",
          placeholder: "مثال: d450",
        },
        {
          id: "activityNotes",
          label: "ظرفیت و عملکرد در تکالیف روزمره",
          type: "textarea",
          required: true,
        },
      ],
    },
    {
      stepId: "participation",
      title: "مشارکت",
      fields: [
        {
          id: "participationNotes",
          label: "حضور در موقعیت‌های زندگی و اجتماع",
          type: "textarea",
          required: true,
        },
      ],
    },
    {
      stepId: "env",
      title: "عوامل محیطی",
      fields: [
        {
          id: "envNotes",
          label: "تسهیل‌گر یا مانع (e) — اختیاری برای کمیسیون پزشکی",
          type: "textarea",
          help: "کدگذاری e برای کمیسیون پزشکی الزامی نیست؛ برای توانبخشی مفید است.",
        },
      ],
    },
    {
      stepId: "severity",
      title: "تعیین نوع و شدت معلولیت",
      fields: [
        {
          id: "disabilityType",
          label: "نوع معلولیت",
          type: "select",
          required: true,
          options: [
            { value: "11", label: "۱۱ — اختلالات هوشی (ID)" },
            { value: "12", label: "۱۲ — اختلالات عصب‌رشدی (NDD)" },
            { value: "13", label: "۱۳ — اختلالات سایکوتیک (PD)" },
            { value: "14", label: "۱۴ — اختلالات عصب‌شناختی (NCD)" },
            { value: "21", label: "۲۱ — اختلال بینایی (VI)" },
            { value: "22", label: "۲۲ — اختلال شنوایی (HI)" },
            { value: "30", label: "۳۰ — صوت و گفتار (V&S)" },
            { value: "71", label: "۷۱ — اسکلتی‌ـ‌عضلانی (MS)" },
            { value: "72", label: "۷۲ — عصبی‌ـ‌اسکلتی‌ـ‌عضلانی (NMS)" },
          ],
        },
        {
          id: "severity",
          label: "شدت",
          type: "select",
          required: true,
          options: [
            { value: "mild", label: "خفیف" },
            { value: "moderate", label: "متوسط" },
            { value: "severe", label: "شدید" },
            { value: "very_severe", label: "خیلی شدید" },
          ],
        },
        {
          id: "summary",
          label: "جمع‌بندی",
          type: "textarea",
          placeholder: "آسیب‌ها + محدودیت فعالیت/مشارکت",
        },
      ],
    },
  ],
};

export const ICF_ASSESSMENT_FORM_EN: WorkflowForm = {
  id: "icf-assessment-form",
  title: "ICF assessment form",
  description: "Assessment steps from the uploaded ICF guide.",
  startLabel: "Start",
  nextLabel: "Next",
  backLabel: "Back",
  submitLabel: "Submit assessment",
  doneTitle: "Assessment completed",
  doneMessage: "ICF assessment summary captured (demo in chat).",
  pages: [
    {
      stepId: "health",
      title: "Health condition",
      fields: [
        {
          id: "healthCondition",
          label: "Disease / disorder / injury",
          type: "textarea",
          required: true,
        },
      ],
    },
    {
      stepId: "body",
      title: "Body structure & function",
      fields: [
        {
          id: "bodyCodes",
          label: "Related s / b codes",
          type: "text",
          placeholder: "e.g. b1100, s750",
        },
        {
          id: "bodyNotes",
          label: "Impairment notes",
          type: "textarea",
          required: true,
        },
      ],
    },
    {
      stepId: "activity",
      title: "Activity",
      fields: [
        {
          id: "activityCodes",
          label: "Activity (d) codes",
          type: "text",
        },
        {
          id: "activityNotes",
          label: "Capacity & daily performance",
          type: "textarea",
          required: true,
        },
      ],
    },
    {
      stepId: "participation",
      title: "Participation",
      fields: [
        {
          id: "participationNotes",
          label: "Involvement in life situations",
          type: "textarea",
          required: true,
        },
      ],
    },
    {
      stepId: "env",
      title: "Environmental factors",
      fields: [
        {
          id: "envNotes",
          label: "Facilitators or barriers (e)",
          type: "textarea",
          help: "e-coding is optional for medical commissions.",
        },
      ],
    },
    {
      stepId: "severity",
      title: "Type & severity",
      fields: [
        {
          id: "disabilityType",
          label: "Disability type",
          type: "select",
          required: true,
          options: [
            { value: "11", label: "11 — Intellectual (ID)" },
            { value: "12", label: "12 — Neurodevelopmental (NDD)" },
            { value: "13", label: "13 — Psychotic (PD)" },
            { value: "14", label: "14 — Neurocognitive (NCD)" },
            { value: "21", label: "21 — Vision (VI)" },
            { value: "22", label: "22 — Hearing (HI)" },
            { value: "30", label: "30 — Voice & speech (V&S)" },
            { value: "71", label: "71 — Musculoskeletal (MS)" },
            { value: "72", label: "72 — Neuromusculoskeletal (NMS)" },
          ],
        },
        {
          id: "severity",
          label: "Severity",
          type: "select",
          required: true,
          options: [
            { value: "mild", label: "Mild" },
            { value: "moderate", label: "Moderate" },
            { value: "severe", label: "Severe" },
            { value: "very_severe", label: "Very severe" },
          ],
        },
        {
          id: "summary",
          label: "Summary",
          type: "textarea",
        },
      ],
    },
  ],
};
