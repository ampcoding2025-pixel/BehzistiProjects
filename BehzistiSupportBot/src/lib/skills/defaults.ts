import type { SkillRecord } from "./types";

const now = () => new Date().toISOString();

export const DEFAULT_SKILLS: SkillRecord[] = [
  {
    id: "skill-welcome",
    kind: "builtin",
    key: "welcome",
    titleFa: "ارسال پیام خوش‌آمدگویی",
    titleEn: "Send welcome message",
    descriptionFa:
      "در شروع گفتگو یک پیام خوش‌آمدگویی از پیش‌تعریف‌شده یا بر اساس زمینه ارسال کند.",
    descriptionEn:
      "Send a predefined or context-based welcome message when a chat starts.",
    icon: "wave",
    enabled: true,
    removable: false,
    config: {
      messageFa:
        "سلام، به سامانه هوشمند پاسخگویی و پشتیبانی سازمانی سازمان بهزیستی کشور خوش آمدید. سؤال خود را درباره بخشنامه‌ها، قوانین، خدمات و پاسخ‌های سازمانی بپرسید.",
      messageEn:
        "Hello — welcome to organizational support at the State Welfare Organization. Ask about circulars, rules, services, and official answers.",
    },
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "skill-collect",
    kind: "builtin",
    key: "collect",
    titleFa: "اطلاعات تماس مراجع",
    titleEn: "Visitor contact details",
    descriptionFa:
      "فرم اطلاعات تماس مراجع را در شروع گفتگو نمایش دهد (نام و تلفن/ایمیل). از صفحه مهارت‌ها یا دکمه + در چت قابل فعال/غیرفعال‌سازی است.",
    descriptionEn:
      "Show the visitor contact form at chat start (name and phone/email). Toggle from Skills or the chat + menu.",
    icon: "id",
    enabled: true,
    removable: false,
    config: {
      askNameFa: "برای پیگیری بهتر، لطفاً نام و نام خانوادگی خود را بنویسید.",
      askNameEn: "For better follow-up, please share your full name.",
      askContactFa: "متشکرم. لطفاً شماره تماس یا ایمیل خود را نیز وارد کنید.",
      askContactEn: "Thanks. Please also share your phone number or email.",
      doneFa: "اطلاعات شما ثبت شد. حالا می‌توانید سؤال خود را بپرسید.",
      doneEn: "Your details were saved. You can ask your question now.",
    },
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "skill-tickets",
    kind: "builtin",
    key: "tickets",
    titleFa: "مدیریت درخواست‌ها",
    titleEn: "Handle tickets",
    descriptionFa:
      "پیگیری وضعیت درخواست در دیده‌بان، نمایش گام‌های طی‌شده/باقی‌مانده، و ایجاد یا به‌روزرسانی درخواست.",
    descriptionEn:
      "Track Didban request status with passed/remaining steps, and create or update follow-up requests.",
    icon: "ticket",
    enabled: true,
    removable: false,
    config: {
      createKeywords: [
        "درخواست",
        "تیکت",
        "پیگیری",
        "ثبت درخواست",
        "شکایت",
        "ticket",
        "follow up",
        "follow-up",
      ],
      updateKeywords: [
        "به‌روزرسانی درخواست",
        "وضعیت درخواست",
        "update ticket",
        "ticket status",
      ],
    },
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "skill-transfer",
    kind: "builtin",
    key: "transfer",
    titleFa: "انتقال به کارشناس",
    titleEn: "Transfer to human",
    descriptionFa:
      "درخواست مراجعین یا ناتوانی دستیار در پاسخ، گفتگو را به کارشناس منتقل کند.",
    descriptionEn:
      "Transfer chats to a teammate on request or if the assistant can't help.",
    icon: "transfer",
    enabled: true,
    removable: false,
    config: {
      autoOnLowConfidence: true,
    },
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "skill-recommend",
    kind: "builtin",
    key: "recommend",
    titleFa: "پیشنهاد خدمات",
    titleEn: "Suggest services",
    descriptionFa: "بر اساس نیاز مراجعین، خدمات یا موارد مرتبط را پیشنهاد دهد.",
    descriptionEn: "Suggest related services based on client needs.",
    icon: "cart",
    enabled: true,
    removable: false,
    setupRequired: false,
    config: {
      services: [
        {
          title: "تعیین نوع و شدت معلولیت (کمیسیون پزشکی ICF)",
          titleEn: "Disability type & severity (ICF medical commission)",
          keywords: ["معلولیت", "کمیسیون", "icf", "شدت", "disability", "commission"],
        },
        {
          title: "خدمات توانبخشی و حمایت‌های تخصصی",
          titleEn: "Rehabilitation & specialized support services",
          keywords: ["توانبخشی", "حمایت", "خدمات", "rehab", "support", "service"],
        },
        {
          title: "مشاوره و انتقال به کارشناس تخصصی",
          titleEn: "Consultation & specialist handoff",
          keywords: ["مشاوره", "کارشناس", "راهنمایی", "consult", "help"],
        },
      ],
    },
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "skill-workflow",
    kind: "builtin",
    key: "workflow",
    titleFa: "گردش‌کار و نمودار فرآیند",
    titleEn: "Workflow & process chart",
    descriptionFa:
      "در پرسش‌های مربوط به فرآیند (مثل کمیسیون ICF) نمودار گردش‌کار و فرم شروع را نمایش دهد.",
    descriptionEn:
      "Show workflow charts and Start forms for process questions (e.g. ICF commissions).",
    icon: "workflow",
    enabled: true,
    removable: false,
    config: {},
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "skill-armaghan-story",
    kind: "builtin",
    key: "armaghan-story",
    titleFa: "داستان پرونده ارمغان",
    titleEn: "Armaghan person story",
    descriptionFa:
      "با کد ملی یا انتخاب تصادفی، تاریخچه فرد را از ارمغان (مدارک، اجتماعی، توانبخشی، مستمری، یارانه) به‌ترتیب زمان بخواند و گزارش داستانی بدهد.",
    descriptionEn:
      "By national ID or random pick, read the Armaghan dossier history (docs, social, rehab, pension, subsidy) in time order and return a narrative story report.",
    icon: "id",
    enabled: true,
    removable: false,
    config: {
      triggerKeywords: [
        "کد ملی",
        "کدملی",
        "داستان پرونده",
        "تاریخچه",
        "تحقیق",
        "خلاصه پرونده",
        "armaghan story",
        "national id",
        "nid",
      ],
    },
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
];

export function stampDefaults(at = now()): SkillRecord[] {
  return DEFAULT_SKILLS.map((s) => ({ ...s, updatedAt: at }));
}
