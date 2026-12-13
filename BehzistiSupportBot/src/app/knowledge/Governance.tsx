"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useLocale } from "@/lib/i18n/locale";
import { segmentPersianText } from "@/lib/ingest/persian-text-quality";
import { ShareUploadModal } from "@/components/ShareUploadModal";
import type { KnowledgeShareTarget } from "@/lib/types";
import "./governance.css";

type UploadItem = {
  id: string;
  title: string;
  source: string;
  text: string;
  tags: string[];
  categoryIds: string[];
  governance: {
    status: string;
    version?: string;
    documentNumber?: string;
    issuer?: string;
    owner?: string;
    effectiveFrom?: string;
    effectiveTo?: string;
  };
  updatedAt: string;
  ownerId?: string;
  shares?: KnowledgeShareTarget[];
  extractionStatus?: string;
  originalFileName?: string;
  storedFileName?: string;
  mimeType?: string;
  nativeText?: string;
  brokenPersianNative?: boolean;
  pageCorrections?: Record<string, string>;
  ocrJobStatus?: "idle" | "queued" | "processing" | "done" | "failed";
  ocrMismatchPercent?: number;
  ocrPagesDone?: number;
  ocrPagesTotal?: number;
  versionHistory?: Array<{ version: string; at: string; note?: string }>;
};

type PdfPagePreview = {
  page: number;
  totalPages: number;
  imageDataUrl: string;
  nativeText: string;
  approvedText: string | null;
  hasCorrection: boolean;
};

type OcrLayoutLine = {
  text: string;
  broken: boolean;
  bbox: { x0: number; y0: number; x1: number; y1: number };
};

type OcrLayout = {
  imageWidth: number;
  imageHeight: number;
  lines: OcrLayoutLine[];
};

type BrokenFixModal = {
  lineIndex: number;
  brokenText: string;
  suggestion: string;
};

type StepId = "upload" | "review" | "approve" | "publish";

const STEPS: StepId[] = ["upload", "review", "approve", "publish"];

const STEP_META: Record<
  StepId,
  {
    fa: string;
    en: string;
    faDesc: string;
    enDesc: string;
    faTip: string;
    enTip: string;
    faGuide: string[];
    enGuide: string[];
  }
> = {
  upload: {
    fa: "بارگذاری",
    en: "Upload",
    faDesc: "فایل یا متن سند را به‌عنوان پیش‌نویس اضافه کنید",
    enDesc: "Add a file or document text as a draft",
    faTip:
      "PDF (حتی اسکن‌شده)، Word، Excel، TXT یا تصویر را بارگذاری کنید. OCR فارسی خودکار است.",
    enTip:
      "Upload PDF (including scanned), Word, Excel, TXT, or images. Persian OCR runs automatically.",
    faGuide: [
      "نوع سند و دسته‌ها را مشخص کنید تا بعداً در ACL قابل فیلتر باشد.",
      "برای PDF اسکن‌شده متن با OCR فارسی استخراج می‌شود؛ در مرحله بعد اصلاح کنید.",
      "شماره سند و صادرکننده را وارد کنید تا استناد در پاسخ‌ها کامل باشد.",
      "پس از ذخیره، سند به‌صورت پیش‌نویس در صف «بررسی» قرار می‌گیرد.",
    ],
    enGuide: [
      "Set type and categories so ACL filtering works later.",
      "Scanned PDFs get Persian OCR; fix the text in Review.",
      "Add document number and issuer for clearer citations.",
      "After save, the draft appears in the Review queue.",
    ],
  },
  review: {
    fa: "بررسی",
    en: "Review",
    faDesc: "متن را کامل کنید و برای تأیید بفرستید",
    enDesc: "Complete the text and send for approval",
    faTip: "متن استخراج‌شده را بخوانید، غلط‌های OCR را اصلاح کنید، سپس به تأیید بفرستید.",
    enTip: "Read extracted text, fix OCR mistakes, then send for approval.",
    faGuide: [
      "از صف سمت راست/چپ یک پیش‌نویس را انتخاب کنید.",
      "متن را ویرایش کنید تا دقیق و قابل استناد باشد.",
      "«ذخیره متن» فقط پیش‌نویس را نگه می‌دارد؛ «ارسال به تأیید» مرحله بعد را باز می‌کند.",
      "OCR در پس‌زمینه اجرا می‌شود — می‌توانید تأیید/انتشار را بدون انتظار برای OCR ادامه دهید.",
    ],
    enGuide: [
      "Pick a draft from the step queue.",
      "Edit until the text is accurate and citable.",
      "“Save text” keeps the draft; “Send for approval” moves it forward.",
      "OCR runs in the background — you can approve/publish without waiting for it.",
    ],
  },
  approve: {
    fa: "تأیید",
    en: "Approve",
    faDesc: "اسناد در صف بررسی را تأیید کنید",
    enDesc: "Approve documents waiting in review",
    faTip: "محتوا را از نظر صحت سازمانی تأیید کنید یا به پیش‌نویس برگردانید.",
    enTip: "Confirm organizational accuracy, or send back to draft.",
    faGuide: [
      "فقط اسناد «در بررسی» در این صف دیده می‌شوند.",
      "متن را یک‌بار دیگر مرور کنید؛ این مرحله مجوز انتشار است.",
      "در صورت نیاز به اصلاح بیشتر، «بازگشت به پیش‌نویس» را بزنید.",
      "پس از تأیید، سند آماده انتشار می‌شود.",
    ],
    enGuide: [
      "Only “in review” items appear here.",
      "This is the authorization gate before publishing.",
      "Use “Back to draft” if more edits are needed.",
      "After approve, the document is ready to publish.",
    ],
  },
  publish: {
    fa: "انتشار",
    en: "Publish",
    faDesc: "اسناد تأییدشده را منتشر یا مدیریت کنید",
    enDesc: "Publish approved documents or manage live ones",
    faTip: "فقط اسناد منتشرشده در پاسخ چت استفاده می‌شوند. منسوخ/لغو فوری از بازیابی خارج می‌کند.",
    enTip: "Only published docs are used in chat. Deprecate/revoke removes them from retrieval.",
    faGuide: [
      "«انتشار» سند را وارد پایگاه دانش پاسخ‌گو می‌کند.",
      "برای سند قدیمی، «منسوخ» یا «لغو انتشار» را بزنید تا در پاسخ‌ها نیاید.",
      "تاریخچه نسخه هنگام انتشار مجدد ثبت می‌شود.",
      "بعد از انتشار، از صفحه «دانش» و «اعطای دسترسی» کنترل دسترسی را تنظیم کنید.",
    ],
    enGuide: [
      "Publish adds the doc to the answerable knowledge base.",
      "Deprecate or revoke so outdated content stops appearing in answers.",
      "Version history is recorded on republish.",
      "Then use the Knowledge and Grant access pages to configure ACL.",
    ],
  },
};

const STATUS_FA: Record<string, string> = {
  draft: "پیش‌نویس",
  in_review: "در بررسی",
  approved: "تأییدشده",
  published: "منتشرشده",
  deprecated: "منسوخ",
  revoked: "لغوشده",
};

const STATUS_EN: Record<string, string> = {
  draft: "Draft",
  in_review: "In review",
  approved: "Approved",
  published: "Published",
  deprecated: "Deprecated",
  revoked: "Revoked",
};

function statusLabel(status: string, rtl: boolean) {
  return (rtl ? STATUS_FA : STATUS_EN)[status] || status;
}

function ocrJobLabel(
  item: {
    ocrJobStatus?: string;
    extractionStatus?: string;
    brokenPersianNative?: boolean;
    ocrPagesDone?: number;
    ocrPagesTotal?: number;
  },
  rtl: boolean,
) {
  const s = item.ocrJobStatus || "idle";
  if (s === "queued") return rtl ? "در صف OCR" : "OCR queued";
  if (s === "processing") {
    if (item.ocrPagesTotal) {
      const done = item.ocrPagesDone || 0;
      return rtl
        ? `در حال OCR (${done}/${item.ocrPagesTotal})`
        : `OCR… (${done}/${item.ocrPagesTotal})`;
    }
    return rtl ? "در حال OCR" : "OCR in progress";
  }
  if (item.extractionStatus === "ocr_ok" || (s === "done" && item.extractionStatus !== "ok")) {
    return rtl ? "OCR انجام شد" : "OCR done";
  }
  if (
    s === "failed" ||
    item.extractionStatus === "needs_ocr" ||
    (item.brokenPersianNative && s !== "done")
  ) {
    return rtl ? "نیاز به OCR / ناموفق" : "OCR needed / failed";
  }
  if (s === "done" && item.extractionStatus === "ok") {
    return rtl ? "متن لایه PDF (بدون OCR)" : "PDF text layer (no OCR)";
  }
  if (item.extractionStatus === "ok") {
    return rtl ? "متن لایه PDF (بدون OCR)" : "PDF text layer (no OCR)";
  }
  return rtl ? "—" : "—";
}

function isOcrPending(item: {
  ocrJobStatus?: string;
  extractionStatus?: string;
}) {
  return (
    item.ocrJobStatus === "queued" ||
    item.ocrJobStatus === "processing" ||
    item.extractionStatus === "needs_ocr"
  );
}

function shareLabels(
  shares: KnowledgeShareTarget[] | undefined,
  type: KnowledgeShareTarget["type"],
) {
  const labels = (shares || [])
    .filter((s) => s.type === type)
    .map((s) => s.label || s.id)
    .filter(Boolean);
  if (!labels.length) return "—";
  return labels.join("، ");
}

function stepForStatus(status: string): StepId {
  if (status === "draft") return "review";
  if (status === "in_review") return "approve";
  if (status === "approved" || status === "published") return "publish";
  return "upload";
}

export type GovernanceFocus = {
  kind: "website" | "file" | "article" | "faq";
  titleFa: string;
  titleEn: string;
  descFa: string;
  descEn: string;
  lockedSource?: "faq" | "circular" | "law";
  defaultCategories?: string;
  uploadTipFa?: string;
  uploadTipEn?: string;
  uploadGuideFa?: string[];
  uploadGuideEn?: string[];
};

export function Governance({ focus }: { focus?: GovernanceFocus }) {
  const { dir } = useLocale();
  const rtl = dir === "rtl";

  const router = useRouter();
  const searchParams = useSearchParams();
  const stepFromUrl = searchParams.get("step");
  const sourceFromUrl = searchParams.get("source");
  const idFromUrl = searchParams.get("id");
  const [step, setStep] = useState<StepId>(
    stepFromUrl && STEPS.includes(stepFromUrl as StepId)
      ? (stepFromUrl as StepId)
      : idFromUrl
        ? "review"
        : "upload",
  );

  useEffect(() => {
    if (stepFromUrl === "access") {
      router.replace("/access");
      return;
    }
    if (stepFromUrl && STEPS.includes(stepFromUrl as StepId)) {
      setStep(stepFromUrl as StepId);
    }
  }, [stepFromUrl, router]);
  const [items, setItems] = useState<UploadItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(idFromUrl);
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [tags, setTags] = useState("");
  const [categories, setCategories] = useState(
    focus?.defaultCategories || "circular,faq",
  );
  const [source, setSource] = useState<"faq" | "circular" | "law">(() => {
    if (focus?.lockedSource) return focus.lockedSource;
    if (sourceFromUrl === "faq" || sourceFromUrl === "law" || sourceFromUrl === "circular") {
      return sourceFromUrl;
    }
    return "circular";
  });

  useEffect(() => {
    if (focus?.lockedSource) {
      setSource(focus.lockedSource);
      if (focus.defaultCategories) setCategories(focus.defaultCategories);
      return;
    }
    if (sourceFromUrl === "faq" || sourceFromUrl === "law" || sourceFromUrl === "circular") {
      setSource(sourceFromUrl);
      setCategories(
        sourceFromUrl === "faq"
          ? "faq"
          : sourceFromUrl === "law"
            ? "law"
            : "circular,faq",
      );
    }
  }, [sourceFromUrl, focus]);

  const pageTitle = focus
    ? rtl
      ? focus.titleFa
      : focus.titleEn
    : rtl
      ? "مدیریت دانش"
      : "Knowledge management";
  const pageDesc = focus
    ? rtl
      ? focus.descFa
      : focus.descEn
    : rtl
      ? "مسیر یکپارچه: بارگذاری → بررسی → تأیید → انتشار. فقط اسناد منتشرشده در پاسخ‌ها استفاده می‌شوند."
      : "Guided path: upload → review → approve → publish. Only published docs are used in answers.";
  const uploadTip = focus
    ? rtl
      ? focus.uploadTipFa || STEP_META.upload.faTip
      : focus.uploadTipEn || STEP_META.upload.enTip
    : rtl
      ? STEP_META.upload.faTip
      : STEP_META.upload.enTip;
  const uploadGuide = focus
    ? rtl
      ? focus.uploadGuideFa || STEP_META.upload.faGuide
      : focus.uploadGuideEn || STEP_META.upload.enGuide
    : rtl
      ? STEP_META.upload.faGuide
      : STEP_META.upload.enGuide;
  const [documentNumber, setDocumentNumber] = useState("");
  const [issuer, setIssuer] = useState("سازمان بهزیستی کشور");
  const [effectiveFrom, setEffectiveFrom] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editText, setEditText] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [pdfPage, setPdfPage] = useState(1);
  const [pdfPreview, setPdfPreview] = useState<PdfPagePreview | null>(null);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [magicText, setMagicText] = useState("");
  const [magicBusy, setMagicBusy] = useState(false);
  const [filterBrokenOnly, setFilterBrokenOnly] = useState(false);
  const [ocrLayout, setOcrLayout] = useState<OcrLayout | null>(null);
  const [fixModal, setFixModal] = useState<BrokenFixModal | null>(null);
  const [fixBusy, setFixBusy] = useState(false);
  const [shareFor, setShareFor] = useState<UploadItem | null>(null);
  const ocrByPageRef = useRef<Record<number, string>>({});
  const ocrLayoutByPageRef = useRef<Record<number, OcrLayout>>({});
  const navLockRef = useRef(false);
  const ocrInputRef = useRef<HTMLTextAreaElement | null>(null);
  const ocrBackdropRef = useRef<HTMLDivElement | null>(null);

  const load = useCallback(async () => {
    const up = await fetch("/api/knowledge/upload").then((r) => r.json());
    setItems(up.items || []);
    return (up.items || []) as UploadItem[];
  }, []);

  useEffect(() => {
    void load().catch((e) => setError(String(e)));
  }, [load]);

  // Poll while any upload has OCR queued/processing
  useEffect(() => {
    const pending = items.some(
      (i) =>
        i.ocrJobStatus === "queued" || i.ocrJobStatus === "processing",
    );
    if (!pending) return;
    const t = window.setInterval(() => {
      void load().catch(() => undefined);
    }, 2500);
    return () => window.clearInterval(t);
  }, [items, load]);

  const active = useMemo(
    () => items.find((i) => i.id === activeId) || null,
    [items, activeId],
  );

  const scopedItems = useMemo(() => {
    if (!focus?.lockedSource) return items;
    return items.filter((i) => i.source === focus.lockedSource);
  }, [items, focus?.lockedSource]);

  const stepItems = useMemo(() => {
    if (step === "review")
      return scopedItems.filter((i) => i.governance.status === "draft");
    if (step === "approve")
      return scopedItems.filter((i) => i.governance.status === "in_review");
    if (step === "publish")
      return scopedItems.filter(
        (i) =>
          i.governance.status === "approved" ||
          i.governance.status === "published",
      );
    return scopedItems;
  }, [scopedItems, step]);

  const deepLinkOpenedRef = useRef<string | null>(null);

  useEffect(() => {
    if (idFromUrl && activeId === idFromUrl) return;
    if (!activeId && stepItems[0]) setActiveId(stepItems[0].id);
    if (activeId && stepItems.length && !stepItems.some((i) => i.id === activeId)) {
      setActiveId(stepItems[0]?.id || null);
    }
  }, [step, stepItems, activeId, idFromUrl]);

  useEffect(() => {
    if (active && (step === "review" || step === "approve" || step === "publish")) {
      setEditText(active.text || "");
    }
  }, [active?.id, step]);

  useEffect(() => {
    if (step !== "review" && step !== "approve" && step !== "publish") {
      setModalOpen(false);
    }
  }, [step]);

  const isPdfItem = useCallback((item: UploadItem | null) => {
    if (!item) return false;
    return Boolean(
      item.storedFileName?.toLowerCase().endsWith(".pdf") ||
        item.originalFileName?.toLowerCase().endsWith(".pdf") ||
        item.mimeType === "application/pdf",
    );
  }, []);

  const syncOcrScroll = useCallback(() => {
    const input = ocrInputRef.current;
    const backdrop = ocrBackdropRef.current;
    if (!input || !backdrop) return;
    backdrop.scrollTop = input.scrollTop;
    backdrop.scrollLeft = input.scrollLeft;
  }, []);

  const applyOcrPayload = useCallback(
    (page: number, corrected: string, layout?: OcrLayout | null) => {
      ocrByPageRef.current[page] = corrected;
      setMagicText(corrected);
      if (layout && layout.imageWidth > 0) {
        ocrLayoutByPageRef.current[page] = layout;
        setOcrLayout(layout);
      }
    },
    [],
  );

  const runPageOcr = useCallback(
    async (id: string, page: number, force = false) => {
      if (!force && ocrByPageRef.current[page]) {
        const cached = ocrByPageRef.current[page];
        setMagicText(cached);
        setOcrLayout(ocrLayoutByPageRef.current[page] || null);
        setMagicBusy(false);
        return cached;
      }
      setMagicBusy(true);
      setError(null);
      try {
        const res = await fetch("/api/knowledge/upload/page", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "ocr", id, page }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "ocr_failed");
        const corrected = String(data.correctedText || "");
        const layout: OcrLayout = {
          imageWidth: Number(data.imageWidth) || 0,
          imageHeight: Number(data.imageHeight) || 0,
          lines: Array.isArray(data.lines) ? data.lines : [],
        };
        applyOcrPayload(page, corrected, layout);
        return corrected;
      } catch (e) {
        setError(e instanceof Error ? e.message : "ocr_error");
        return "";
      } finally {
        setMagicBusy(false);
      }
    },
    [applyOcrPayload],
  );

  const loadPdfPage = useCallback(
    async (id: string, page: number) => {
      if (navLockRef.current) return;
      navLockRef.current = true;
      setPdfPage(page);
      setPdfLoading(true);
      setFilterBrokenOnly(false);
      setFixModal(null);
      setError(null);

      const cached = ocrByPageRef.current[page];
      if (cached) {
        setMagicText(cached);
        setOcrLayout(ocrLayoutByPageRef.current[page] || null);
        setMagicBusy(false);
      } else {
        setMagicBusy(true);
      }

      try {
        const res = await fetch(
          `/api/knowledge/upload/page?id=${encodeURIComponent(id)}&page=${page}`,
        );
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "page_failed");
        const preview: PdfPagePreview = {
          page: data.page,
          totalPages: data.totalPages,
          imageDataUrl: data.imageDataUrl || "",
          nativeText: data.nativeText || "",
          approvedText: data.approvedText || null,
          hasCorrection: Boolean(data.hasCorrection),
        };
        setPdfPreview(preview);
        setPdfPage(data.page);

        if (data.approvedText) {
          ocrByPageRef.current[data.page] = data.approvedText;
          setMagicText(data.approvedText);
          setOcrLayout(ocrLayoutByPageRef.current[data.page] || null);
          setMagicBusy(false);
        } else if (ocrByPageRef.current[data.page]) {
          setMagicText(ocrByPageRef.current[data.page]);
          setOcrLayout(ocrLayoutByPageRef.current[data.page] || null);
          setMagicBusy(false);
        } else {
          await runPageOcr(id, data.page);
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : "page_error");
      } finally {
        setPdfLoading(false);
        navLockRef.current = false;
      }
    },
    [runPageOcr],
  );

  // Deep-link from /knowledge row click: /governance/file?id=…
  useEffect(() => {
    if (!idFromUrl || !items.length) return;
    const hit = items.find((i) => i.id === idFromUrl);
    if (!hit) return;
    const needed = stepForStatus(hit.governance.status);
    if (step !== needed) {
      setStep(needed);
      return;
    }
    if (activeId !== hit.id) setActiveId(hit.id);
    if (deepLinkOpenedRef.current === idFromUrl) return;
    deepLinkOpenedRef.current = idFromUrl;
    setMagicText("");
    setFilterBrokenOnly(false);
    setPdfPage(1);
    setModalOpen(true);
    setError(null);
    const isPdf = Boolean(
      hit.storedFileName?.toLowerCase().endsWith(".pdf") ||
        hit.originalFileName?.toLowerCase().endsWith(".pdf") ||
        hit.mimeType === "application/pdf",
    );
    if (isPdf) void loadPdfPage(hit.id, 1);
    else setPdfPreview(null);
  }, [idFromUrl, items, step, activeId, loadPdfPage]);

  /** Broken lines inside the current page OCR output (same text you edit). */
  const ocrSegments = useMemo(
    () => segmentPersianText(magicText || ""),
    [magicText],
  );

  const brokenOcrSegments = useMemo(
    () => ocrSegments.filter((s) => s.broken),
    [ocrSegments],
  );

  const pageBrokenCount = brokenOcrSegments.length;

  const pdfBrokenBoxes = useMemo(() => {
    if (!ocrLayout?.imageWidth || !ocrLayout.imageHeight) return [];
    return ocrLayout.lines
      .map((line, i) => ({ line, i }))
      .filter(({ line }) => line.broken)
      .map(({ line, i }) => ({
        key: i,
        text: line.text,
        style: {
          left: `${(line.bbox.x0 / ocrLayout.imageWidth) * 100}%`,
          top: `${(line.bbox.y0 / ocrLayout.imageHeight) * 100}%`,
          width: `${((line.bbox.x1 - line.bbox.x0) / ocrLayout.imageWidth) * 100}%`,
          height: `${((line.bbox.y1 - line.bbox.y0) / ocrLayout.imageHeight) * 100}%`,
        } as CSSProperties,
      }));
  }, [ocrLayout]);

  const openBrokenFix = useCallback(
    (lineIndex: number, brokenText: string, suggestion?: string) => {
      if (step !== "review") return;
      setFixModal({
        lineIndex,
        brokenText,
        suggestion: suggestion ?? brokenText,
      });
    },
    [step],
  );

  const openBrokenFixFromPdf = useCallback(
    (boxText: string) => {
      const norm = boxText.replace(/\s+/g, " ").trim();
      const idx = ocrSegments.findIndex(
        (s) => s.text.replace(/\s+/g, " ").trim() === norm,
      );
      const lineIndex = idx >= 0 ? idx : ocrSegments.findIndex((s) => s.broken);
      openBrokenFix(
        lineIndex >= 0 ? lineIndex : 0,
        idx >= 0 ? ocrSegments[idx].text : boxText,
        boxText,
      );
    },
    [ocrSegments, openBrokenFix],
  );

  const saveBrokenFix = useCallback(async () => {
    if (!fixModal || !activeId || !pdfPreview) return;
    const nextLines = magicText.split(/\n/);
    while (nextLines.length <= fixModal.lineIndex) nextLines.push("");
    nextLines[fixModal.lineIndex] = fixModal.suggestion;
    const nextText = nextLines.join("\n");
    setMagicText(nextText);
    ocrByPageRef.current[pdfPreview.page] = nextText;
    setFixBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/knowledge/upload/page", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "approve_page",
          id: activeId,
          page: pdfPreview.page,
          text: nextText,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "approve_failed");
      const list = await load();
      const updated = list.find((i) => i.id === activeId);
      if (updated) setEditText(updated.text || "");
      setPdfPreview((prev) =>
        prev
          ? { ...prev, approvedText: nextText.trim(), hasCorrection: true }
          : prev,
      );
      setInfo(
        rtl
          ? `خط اصلاح شد و در صفحه ${pdfPreview.page} ذخیره شد`
          : `Line fixed and saved on page ${pdfPreview.page}`,
      );
      setFixModal(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "fix_save_error");
    } finally {
      setFixBusy(false);
    }
  }, [fixModal, activeId, pdfPreview, magicText, load, rtl]);

  useEffect(() => {
    if (!modalOpen) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        if (fixModal) {
          setFixModal(null);
          return;
        }
        setModalOpen(false);
        return;
      }
      if (!activeId || !isPdfItem(active) || !pdfPreview || pdfLoading) {
        return;
      }
      if (e.key === "ArrowLeft") {
        const next = rtl
          ? Math.min(pdfPreview.totalPages, pdfPage + 1)
          : Math.max(1, pdfPage - 1);
        if (next !== pdfPage) void loadPdfPage(activeId, next);
      }
      if (e.key === "ArrowRight") {
        const next = rtl
          ? Math.max(1, pdfPage - 1)
          : Math.min(pdfPreview.totalPages, pdfPage + 1);
        if (next !== pdfPage) void loadPdfPage(activeId, next);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    modalOpen,
    fixModal,
    activeId,
    active,
    isPdfItem,
    pdfPreview,
    pdfPage,
    pdfLoading,
    rtl,
    loadPdfPage,
  ]);

  function openPreview(id: string, fromItems?: UploadItem[]) {
    const list = fromItems || items;
    const item = list.find((i) => i.id === id) || null;
    setActiveId(id);
    setMagicText("");
    setFilterBrokenOnly(false);
    setPdfPage(1);
    setModalOpen(true);
    setError(null);
    if (isPdfItem(item)) {
      void loadPdfPage(id, 1);
    } else {
      setPdfPreview(null);
    }
  }

  async function approveMagicPage(andProceed = false) {
    if (!activeId || !pdfPreview || !magicText.trim()) return;
    setMagicBusy(true);
    setError(null);
    const savedPage = pdfPreview.page;
    const totalPages = pdfPreview.totalPages;
    try {
      const res = await fetch("/api/knowledge/upload/page", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "approve_page",
          id: activeId,
          page: savedPage,
          text: magicText,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "approve_failed");
      ocrByPageRef.current[savedPage] = magicText.trim();
      const next = await load();
      const updated = next.find((i) => i.id === activeId);
      if (updated) setEditText(updated.text || "");
      setPdfPreview((prev) =>
        prev
          ? {
              ...prev,
              approvedText: magicText.trim(),
              hasCorrection: true,
            }
          : prev,
      );
      if (andProceed && savedPage < totalPages) {
        setInfo(
          rtl
            ? `صفحه ${savedPage} ذخیره شد — رفتن به صفحه بعد`
            : `Page ${savedPage} saved — opening next`,
        );
        setMagicBusy(false);
        await loadPdfPage(activeId, savedPage + 1);
        return;
      }
      setInfo(
        rtl
          ? `صفحه ${savedPage} با متن اصلاح‌شده جایگزین شد`
          : `Page ${savedPage} replaced with corrected text`,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "approve_error");
    } finally {
      setMagicBusy(false);
    }
  }

  async function createDraft() {
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      let res: Response;
      if (file) {
        const form = new FormData();
        form.set("action", "create");
        form.set("file", file);
        form.set("source", source);
        form.set("title", title || file.name.replace(/\.[^.]+$/, ""));
        form.set("tags", tags);
        form.set("categoryIds", categories);
        form.set("documentNumber", documentNumber);
        form.set("issuer", issuer);
        form.set("effectiveFrom", effectiveFrom);
        if (text.trim()) form.set("text", text);
        res = await fetch("/api/knowledge/upload", { method: "POST", body: form });
      } else {
        res = await fetch("/api/knowledge/upload", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          source,
          title,
          text,
          tags: tags.split(/[,\s]+/).filter(Boolean),
          categoryIds: categories.split(/[,\s]+/).filter(Boolean),
            documentNumber: documentNumber || undefined,
            issuer: issuer || undefined,
            effectiveFrom: effectiveFrom || undefined,
        }),
      });
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "create_failed");
      if (data.extraction?.warning) setInfo(String(data.extraction.warning));
      setTitle("");
      setText("");
      setDocumentNumber("");
      setFile(null);
      const next = await load();
      const createdId = data.item?.id as string | undefined;
      const pickId = createdId || next[0]?.id;
      if (pickId) setActiveId(pickId);
      setStep("review");
      setInfo(
        data.extraction?.ocrJobStatus === "queued"
          ? rtl
            ? "فایل ذخیره شد — OCR در پس‌زمینه اجرا می‌شود"
            : "File saved — OCR is running in the background"
          : rtl
            ? "پیش‌نویس ذخیره شد — متن را بررسی کنید"
            : "Draft saved — review the text next",
      );
      // Open file preview automatically (no need to click the eye icon)
      if (pickId) {
        openPreview(pickId, next);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "error");
    } finally {
      setBusy(false);
    }
  }

  async function seedFixtures() {
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const res = await fetch("/api/knowledge/upload", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "seed_fixtures" }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "seed_failed");
      const next = await load();
      const first = (data.created?.[0]?.id as string | undefined) || next.find((i) => i.governance.status === "draft")?.id;
      if (first) setActiveId(first);
      setStep("review");
      setInfo(
        rtl
          ? `${data.count ?? 0} نمونه از دانش سازمانی بارگذاری شد`
          : `Seeded ${data.count ?? 0} knowledge fixture(s)`,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "error");
    } finally {
      setBusy(false);
    }
  }

  async function transition(id: string, status: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/knowledge/upload", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "transition", id, status }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "transition_failed");
      await load();
      setActiveId(id);
      setStep(stepForStatus(status));
      setInfo(
        rtl
          ? `وضعیت به «${statusLabel(status, true)}» تغییر کرد`
          : `Moved to ${statusLabel(status, false)}`,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "error");
    } finally {
      setBusy(false);
    }
  }

  async function saveEdit(thenTransition?: string) {
    if (!activeId) return;
    setBusy(true);
    setError(null);
    try {
      const current = items.find((i) => i.id === activeId);
      const ocrPending = current ? isOcrPending(current) : false;
      const hasText = Boolean(editText.trim());
      // While OCR runs in the background, allow lifecycle progress without saving empty text.
      if (hasText) {
        const res = await fetch("/api/knowledge/upload", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "update_text",
            id: activeId,
            text: editText,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "edit_failed");
      } else if (!thenTransition && !ocrPending) {
        throw new Error(rtl ? "متن خالی است" : "TEXT_REQUIRED");
      }
      if (thenTransition) {
        await transition(activeId, thenTransition);
        return;
      }
      await load();
      setInfo(rtl ? "متن ذخیره شد" : "Text saved");
    } catch (e) {
      setError(e instanceof Error ? e.message : "error");
    } finally {
      setBusy(false);
    }
  }

  const canSubmit =
    Boolean(file) || (title.trim().length > 0 && text.trim().length > 0);

  const stepIndex = STEPS.indexOf(step);

  return (
    <div className="kn-gov" dir={dir}>
      <div
        className={`kn-gov__inner${
          step !== "upload" ? " kn-gov__inner--wide" : ""
        }`}
      >
        <header className="kn-gov__header">
          <h1 className="kn-gov__title">{pageTitle}</h1>
          <p className="kn-gov__desc">{pageDesc}</p>
      </header>

        <nav className="kn-gov__stepper" aria-label={rtl ? "مراحل انتشار" : "Publishing steps"}>
          <ol className="kn-gov__steps">
            {STEPS.map((id, index) => {
              const meta = STEP_META[id];
              const done = index < stepIndex;
              const current = id === step;
              const tip = rtl ? meta.faTip : meta.enTip;
              return (
                <li key={id} className="kn-gov__step-item">
                  {index > 0 ? (
                    <span className="kn-gov__step-arrow" aria-hidden="true">
                      →
                    </span>
                  ) : null}
                  <button
                    type="button"
                    className={`kn-gov__step${current ? " is-current" : ""}${done ? " is-done" : ""}`}
                    aria-current={current ? "step" : undefined}
                    title={tip}
                    aria-describedby={`kn-gov-tip-${id}`}
                    onClick={() => {
                      setStep(id);
                      setError(null);
                    }}
                  >
                    <span className="kn-gov__step-copy">
                      <span className="kn-gov__step-label">
                        {rtl ? meta.fa : meta.en}
                        {done ? (
                          <span className="kn-gov__step-check" aria-hidden="true">
                            ✓
                          </span>
                        ) : null}
                        <span
                          className="kn-gov__tip"
                          onClick={(e) => e.stopPropagation()}
                          onKeyDown={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            className="kn-gov__tip-mark"
                            aria-label={
                              rtl ? `راهنمای ${meta.fa}` : `Guide: ${meta.en}`
                            }
                            aria-describedby={`kn-gov-tip-${id}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              e.currentTarget
                                .closest(".kn-gov__tip")
                                ?.classList.toggle("is-open");
                            }}
                            onBlur={(e) => {
                              const tipEl = e.currentTarget.closest(".kn-gov__tip");
                              // Close when focus leaves the tip control
                              window.setTimeout(() => {
                                if (
                                  tipEl &&
                                  !tipEl.contains(document.activeElement)
                                ) {
                                  tipEl.classList.remove("is-open");
                                }
                              }, 0);
                            }}
                          >
                            ?
                          </button>
                          <span
                            id={`kn-gov-tip-${id}`}
                            className="kn-gov__tip-bubble"
                            role="tooltip"
                          >
                            <span className="kn-gov__tip-bubble-kicker">
                              {rtl ? "راهنمای این مرحله" : "Guide for this step"}
                            </span>
                            <strong className="kn-gov__tip-bubble-title">
                              {rtl ? meta.fa : meta.en}
                            </strong>
                            <p className="kn-gov__tip-bubble-text">{tip}</p>
                            <ol className="kn-gov__tip-bubble-list">
                              {(rtl ? meta.faGuide : meta.enGuide)
                                .slice(0, 4)
                                .map((line) => (
                                  <li key={line}>{line}</li>
                                ))}
                            </ol>
                          </span>
                        </span>
                      </span>
                      <span className="kn-gov__step-hint">
                        {rtl ? meta.faDesc : meta.enDesc}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>

      {error ? (
          <p className="kn-gov__alert" role="alert">
          {error}
          </p>
      ) : null}
        {info ? <p className="kn-gov__notice">{info}</p> : null}

        {step === "upload" ? (
          <section className="kn-gov__section kn-gov__workspace">
            <aside className="kn-gov__guide kn-gov__guide--rail" aria-live="polite">
              <div className="kn-gov__guide-head">
                <span className="kn-gov__guide-kicker">
                  {rtl ? "راهنمای این مرحله" : "Guide for this step"}
                </span>
                <strong className="kn-gov__guide-title">
                  {rtl ? STEP_META.upload.fa : STEP_META.upload.en}
                </strong>
              </div>
              <p className="kn-gov__guide-tip">{uploadTip}</p>
              <ol className="kn-gov__guide-list">
                {uploadGuide.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ol>
            </aside>
            <div className="kn-gov__panel kn-gov__panel--step kn-gov__detail">
            <div className="kn-gov__section-head">
              <div>
                <h2 className="kn-gov__section-title">
                  {rtl ? "۱. بارگذاری سند" : "1. Upload document"}
                </h2>
                <p className="kn-gov__section-desc">
                  {focus
                    ? rtl
                      ? focus.descFa
                      : focus.descEn
                    : rtl
                      ? "فایل دانش سازمانی یا متن را اضافه کنید. PDF اسکن‌شده با OCR فارسی خوانده می‌شود."
                      : "Add an organizational knowledge file or paste text. Scanned PDFs are read with Persian OCR."}
                </p>
              </div>
              <button
                type="button"
                className="kn-btn kn-btn--secondary kn-btn--sm"
                disabled={busy}
                onClick={() => void seedFixtures()}
              >
                <span className="kn-btn__content">
                  {rtl ? "ورود نمونه‌های دانش" : "Import knowledge samples"}
                </span>
              </button>
            </div>

            <div className="kn-gov__form">
              <div className="kn-gov__grid">
                <label className="kn-gov__field">
                  <span className="kn-gov__label">{rtl ? "نوع سند" : "Type"}</span>
          <select
            value={source}
                    disabled={Boolean(focus?.lockedSource)}
                    onChange={(e) =>
                      setSource(e.target.value as "faq" | "circular" | "law")
                    }
                  >
                    <option value="circular">{rtl ? "بخشنامه / فایل" : "Circular / file"}</option>
                    <option value="faq">{rtl ? "پرسش‌متداول" : "FAQ"}</option>
                    <option value="law">{rtl ? "قانون / مقاله" : "Law / article"}</option>
          </select>
                </label>
                <label className="kn-gov__field">
                  <span className="kn-gov__label">{rtl ? "دسته‌ها" : "Categories"}</span>
          <input
                    value={categories}
                    onChange={(e) => setCategories(e.target.value)}
                    placeholder="circular,faq"
                  />
                </label>
                <label className="kn-gov__field kn-gov__field--full">
                  <span className="kn-gov__label">{rtl ? "فایل" : "File"}</span>
                  <div className="kn-gov__file">
                    <input
                      type="file"
                      accept=".pdf,.docx,.xlsx,.xls,.csv,.txt,.png,.jpg,.jpeg"
                      onChange={(e) => setFile(e.target.files?.[0] || null)}
                    />
                    <span className="kn-gov__file-name">
                      {file?.name ||
                        (rtl
                          ? "PDF / Word / Excel / TXT / تصویر — یا فقط متن"
                          : "PDF / Word / Excel / TXT / image — or text only")}
                    </span>
                  </div>
                </label>
                <label className="kn-gov__field kn-gov__field--full">
                  <span className="kn-gov__label">{rtl ? "عنوان" : "Title"}</span>
                  <input value={title} onChange={(e) => setTitle(e.target.value)} />
                </label>
                <label className="kn-gov__field kn-gov__field--full">
                  <span className="kn-gov__label">{rtl ? "متن" : "Text"}</span>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={5}
                    placeholder={
                      rtl
                        ? "اختیاری اگر فایل انتخاب شده باشد"
                        : "Optional when a file is selected"
                    }
                  />
                </label>
                <label className="kn-gov__field">
                  <span className="kn-gov__label">{rtl ? "شماره سند" : "Number"}</span>
          <input
                    value={documentNumber}
                    onChange={(e) => setDocumentNumber(e.target.value)}
                  />
                </label>
                <label className="kn-gov__field">
                  <span className="kn-gov__label">{rtl ? "صادرکننده" : "Issuer"}</span>
                  <input value={issuer} onChange={(e) => setIssuer(e.target.value)} />
                </label>
                <label className="kn-gov__field">
                  <span className="kn-gov__label">{rtl ? "اعتبار از" : "Effective from"}</span>
          <input
                    type="date"
                    value={effectiveFrom}
                    onChange={(e) => setEffectiveFrom(e.target.value)}
                  />
                </label>
                <label className="kn-gov__field">
                  <span className="kn-gov__label">{rtl ? "برچسب‌ها" : "Tags"}</span>
                  <input value={tags} onChange={(e) => setTags(e.target.value)} />
                </label>
              </div>
              <div className="kn-gov__form-actions">
                <button
                  type="button"
                  className="kn-btn kn-btn--primary kn-btn--sm"
                  disabled={busy || !canSubmit}
                  onClick={() => void createDraft()}
                >
                  <span className="kn-btn__content">
                    {rtl ? "ذخیره و ادامه به بررسی" : "Save & continue to review"}
                  </span>
          </button>
              </div>
            </div>
        </div>
      </section>
        ) : null}

        {step === "review" || step === "approve" || step === "publish" ? (
          <section className="kn-gov__section kn-gov__workspace">
            <aside className="kn-gov__guide kn-gov__guide--rail" aria-live="polite">
              <div className="kn-gov__guide-head">
                <span className="kn-gov__guide-kicker">
                  {rtl ? "راهنمای این مرحله" : "Guide for this step"}
                </span>
                <strong className="kn-gov__guide-title">
                  {rtl ? STEP_META[step].fa : STEP_META[step].en}
                </strong>
              </div>
              <p className="kn-gov__guide-tip">
                {rtl ? STEP_META[step].faTip : STEP_META[step].enTip}
              </p>
              <ol className="kn-gov__guide-list">
                {(rtl ? STEP_META[step].faGuide : STEP_META[step].enGuide).map(
                  (line) => (
                    <li key={line}>{line}</li>
                  ),
                )}
              </ol>
            </aside>

            <div className="kn-gov__panel kn-gov__panel--step kn-gov__detail kn-gov__table-panel">
            <div className="kn-gov__queue-head">
              <h2 className="kn-gov__section-title">
                {rtl ? STEP_META[step].fa : STEP_META[step].en}
              </h2>
              <span className="kn-gov__queue-count">{stepItems.length}</span>
            </div>

            {!stepItems.length ? (
              <div className="kn-gov__empty kn-gov__empty--compact">
                <p>
                  {rtl
                    ? "سندی در این مرحله نیست. مرحله قبل را تکمیل کنید یا سند دیگری انتخاب کنید."
                    : "Nothing in this step. Finish the previous step or pick another document."}
                </p>
                <button
                  type="button"
                  className="kn-btn kn-btn--secondary kn-btn--sm"
                  onClick={() => setStep(step === "review" ? "upload" : "review")}
                >
                  <span className="kn-btn__content">
                    {rtl ? "بازگشت" : "Go back"}
                  </span>
                </button>
              </div>
            ) : (
              <div className="kn-gov__table-wrap">
                <table className="kn-gov__table">
                  <thead>
                    <tr>
                      <th scope="col">{rtl ? "عنوان" : "Title"}</th>
                      <th scope="col">{rtl ? "فایل" : "File"}</th>
                      <th scope="col">{rtl ? "وضعیت OCR" : "OCR status"}</th>
                      <th scope="col">{rtl ? "وضعیت" : "Status"}</th>
                      <th scope="col">{rtl ? "حوزه" : "Dept"}</th>
                      <th scope="col">{rtl ? "سطح حوزه" : "Dept level"}</th>
                      <th scope="col">{rtl ? "نقش" : "Role"}</th>
                      <th scope="col">{rtl ? "تیم" : "Team"}</th>
                      <th scope="col">{rtl ? "نام کاربری" : "Username"}</th>
                      <th scope="col">{rtl ? "عملیات" : "Action"}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stepItems.map((item) => (
                      <tr
                key={item.id}
                        className={activeId === item.id && modalOpen ? "is-active" : undefined}
                        onClick={() => openPreview(item.id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            openPreview(item.id);
                          }
                        }}
                        tabIndex={0}
                        role="button"
                        aria-label={
                          rtl
                            ? `پیش‌نمایش ${item.title}`
                            : `Preview ${item.title}`
                        }
                      >
                        <td className="kn-gov__table-title">{item.title}</td>
                        <td className="kn-gov__table-file">
                          {item.originalFileName || "—"}
                        </td>
                        <td>
                          <span
                            className={`kn-gov__pill kn-gov__pill--ocr-${item.ocrJobStatus || "idle"}`}
                          >
                            {ocrJobLabel(item, rtl)}
                          </span>
                        </td>
                        <td>
                          <span
                            className={`kn-gov__pill kn-gov__pill--${item.governance.status}`}
                          >
                            {statusLabel(item.governance.status, rtl)}
                          </span>
                        </td>
                        <td className="kn-gov__acl-cell">
                          {shareLabels(item.shares, "department")}
                        </td>
                        <td className="kn-gov__acl-cell">
                          {shareLabels(item.shares, "org_node")}
                        </td>
                        <td className="kn-gov__acl-cell">
                          {shareLabels(item.shares, "role")}
                        </td>
                        <td className="kn-gov__acl-cell">
                          {shareLabels(item.shares, "team")}
                        </td>
                        <td className="kn-gov__acl-cell">
                          {shareLabels(item.shares, "user")}
                        </td>
                        <td>
                          <div className="kn-gov__row-actions">
                            <button
                              type="button"
                              className="kn-gov__icon-btn"
                              title={rtl ? "مشاهده" : "View"}
                              aria-label={rtl ? "مشاهده" : "View"}
                              onClick={(e) => {
                                e.stopPropagation();
                                openPreview(item.id);
                              }}
                            >
                              <svg
                                viewBox="0 0 24 24"
                                width="18"
                                height="18"
                                aria-hidden="true"
                              >
                                <path
                                  fill="currentColor"
                                  d="M12 5c-5 0-9.27 3.11-11 7 1.73 3.89 6 7 11 7s9.27-3.11 11-7c-1.73-3.89-6-7-11-7zm0 12a5 5 0 1 1 0-10 5 5 0 0 1 0 10zm0-2.5A2.5 2.5 0 1 0 12 9a2.5 2.5 0 0 0 0 5z"
                                />
                              </svg>
                            </button>
                            <button
                              type="button"
                              className="kn-gov__icon-btn"
                              title={
                                rtl
                                  ? "تنظیم دسترسی (حوزه / سطح / نقش / تیم / کاربر)"
                                  : "Access settings (dept / level / role / team / user)"
                              }
                              aria-label={rtl ? "تنظیم دسترسی" : "Access settings"}
                              onClick={(e) => {
                                e.stopPropagation();
                                setShareFor(item);
                              }}
                            >
                              <svg
                                viewBox="0 0 24 24"
                                width="18"
                                height="18"
                                aria-hidden="true"
                              >
                                <path
                                  fill="currentColor"
                                  d="M19.14 12.94c.04-.31.06-.63.06-.94s-.02-.63-.06-.94l2.03-1.58a.5.5 0 0 0 .12-.64l-1.92-3.32a.5.5 0 0 0-.6-.22l-2.39.96a7.1 7.1 0 0 0-1.62-.94l-.36-2.54A.5.5 0 0 0 13.9 2h-3.8a.5.5 0 0 0-.49.42l-.36 2.54c-.58.23-1.12.54-1.62.94l-2.39-.96a.5.5 0 0 0-.6.22L2.72 8.48a.5.5 0 0 0 .12.64l2.03 1.58c-.04.31-.06.63-.06.94s.02.63.06.94l-2.03 1.58a.5.5 0 0 0-.12.64l1.92 3.32c.14.24.43.34.68.22l2.39-.96c.5.4 1.04.72 1.62.94l.36 2.54c.05.24.25.42.49.42h3.8c.24 0 .44-.18.49-.42l.36-2.54c.58-.22 1.12-.54 1.62-.94l2.39.96c.25.12.54.02.68-.22l1.92-3.32a.5.5 0 0 0-.12-.64l-2.03-1.58zM12 15.5A3.5 3.5 0 1 1 12 8.5a3.5 3.5 0 0 1 0 7z"
                                />
                              </svg>
                            </button>
                            <button
                              type="button"
                              className="kn-gov__icon-btn"
                              title={
                                item.governance.status === "in_review"
                                  ? rtl
                                    ? "بازگشت به پیش‌نویس"
                                    : "Return to draft"
                                  : item.governance.status === "approved"
                                    ? rtl
                                      ? "بازگشت به بازبینی"
                                      : "Return to review"
                                    : rtl
                                      ? "بازگشت به مرحله قبل"
                                      : "Go back a step"
                              }
                              aria-label={rtl ? "بازگشت" : "Return"}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (item.governance.status === "in_review") {
                                  void transition(item.id, "draft");
                                  return;
                                }
                                if (item.governance.status === "approved") {
                                  void transition(item.id, "in_review");
                                  return;
                                }
                                setStep(
                                  step === "publish"
                                    ? "approve"
                                    : step === "approve"
                                      ? "review"
                                      : "upload",
                                );
                              }}
                            >
                              <svg
                                viewBox="0 0 24 24"
                                width="18"
                                height="18"
                                aria-hidden="true"
                              >
                                <path
                                  fill="currentColor"
                                  d="M10 9V5l-7 7 7 7v-4.1c5 0 8.5 1.6 11 5.1-1-5-4-10-11-11z"
                                />
                              </svg>
                            </button>
                </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
            )}
            </div>
          </section>
        ) : null}

        {modalOpen && active ? (
          <div
            className="kn-gov__modal-backdrop"
            role="presentation"
            onClick={() => {
              if (fixModal) {
                setFixModal(null);
                return;
              }
              setModalOpen(false);
            }}
          >
            <div
              className="kn-gov__modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="kn-gov-modal-title"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="kn-gov__modal-header">
                <div>
                  <span className="kn-gov__preview-kicker">
                    {rtl ? "محتوای فایل" : "File content"}
                  </span>
                  <h2 id="kn-gov-modal-title" className="kn-gov__modal-title">
                    {active.title}
                  </h2>
                  <p className="kn-gov__card-meta">
                    {active.originalFileName || active.source}
                    {active.governance.documentNumber
                      ? ` · ${active.governance.documentNumber}`
                      : ""}
                    {active.governance.issuer
                      ? ` · ${active.governance.issuer}`
                      : ""}
                  </p>
                </div>
                <div className="kn-gov__modal-header-actions">
                  <span className={`kn-gov__pill kn-gov__pill--${active.governance.status}`}>
                    {statusLabel(active.governance.status, rtl)}
                    {active.governance.version
                      ? ` · v${active.governance.version}`
                      : ""}
                  </span>
                    <button
                      type="button"
                    className="kn-gov__modal-close"
                    aria-label={rtl ? "بستن" : "Close"}
                    onClick={() => setModalOpen(false)}
                  >
                    ×
                    </button>
                </div>
              </div>

              <div className="kn-gov__modal-body">
                <div className="kn-gov__preview-meta">
                  <span>
                    {(active.categoryIds || []).join(", ") ||
                      (rtl ? "بدون دسته" : "No categories")}
                  </span>
                  <span
                    className={`kn-gov__pill kn-gov__pill--ocr-${active.ocrJobStatus || "idle"}`}
                  >
                    {ocrJobLabel(active, rtl)}
                  </span>
                  <span
                    className={`kn-gov__pill kn-gov__pill--${active.governance.status}`}
                  >
                    {statusLabel(active.governance.status, rtl)}
                  </span>
                  {pdfPreview?.hasCorrection ? (
                    <span className="kn-gov__pill kn-gov__pill--approved">
                      {rtl ? "صفحه اصلاح‌شده" : "Page corrected"}
                    </span>
                  ) : null}
                </div>

                {isPdfItem(active) ? (
                  <div className="kn-gov__pdf-viewer">
                    <div className="kn-gov__pdf-toolbar">
                      <button
                        type="button"
                        className="kn-btn kn-btn--secondary kn-btn--sm"
                        disabled={pdfLoading || pdfPage <= 1}
                        onClick={() => void loadPdfPage(active.id, pdfPage - 1)}
                      >
                        <span className="kn-btn__content">
                          {rtl ? "قبلی" : "Prev"}
                        </span>
                      </button>
                      <label className="kn-gov__pdf-page-input">
                        <span>{rtl ? "صفحه" : "Page"}</span>
                        <input
                          type="number"
                          min={1}
                          max={pdfPreview?.totalPages || 1}
                          value={pdfPage}
                          disabled={pdfLoading}
                          onChange={(e) => setPdfPage(Number(e.target.value) || 1)}
                          onBlur={() => {
                            const max = pdfPreview?.totalPages || 1;
                            const next = Math.min(Math.max(1, pdfPage), max);
                            void loadPdfPage(active.id, next);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              const max = pdfPreview?.totalPages || 1;
                              const next = Math.min(Math.max(1, pdfPage), max);
                              void loadPdfPage(active.id, next);
                            }
                          }}
                        />
                        <span>
                          /{" "}
                          {(pdfPreview?.totalPages || 0).toLocaleString(
                            rtl ? "fa-IR" : "en-US",
                          )}
                        </span>
                      </label>
                      <button
                        type="button"
                        className="kn-btn kn-btn--secondary kn-btn--sm"
                        disabled={
                          pdfLoading ||
                          !pdfPreview ||
                          pdfPage >= pdfPreview.totalPages
                        }
                        onClick={() => void loadPdfPage(active.id, pdfPage + 1)}
                      >
                        <span className="kn-btn__content">
                          {rtl ? "بعدی" : "Next"}
                        </span>
                      </button>
                      <label className="kn-gov__filter-switch">
                        <input
                          type="checkbox"
                          checked={filterBrokenOnly}
                          onChange={(e) => setFilterBrokenOnly(e.target.checked)}
                          disabled={!pdfPreview}
                        />
                        <span>
                          {rtl
                            ? `خطوط خراب این صفحه (${pageBrokenCount.toLocaleString("fa-IR")})`
                            : `This page broken (${pageBrokenCount})`}
                        </span>
                      </label>
                      <button
                        type="button"
                        className="kn-gov__magic-pen"
                        title={
                          rtl
                            ? "قلم جادویی: پیشنهاد اصلاح OCR همین صفحه"
                            : "Magic pen: apply OCR suggestion for this page"
                        }
                        disabled={pdfLoading || magicBusy || !pdfPreview}
                        onClick={() =>
                          void runPageOcr(
                            active.id,
                            pdfPreview?.page || pdfPage,
                            true,
                          )
                        }
                      >
                        ✎
                      </button>
                    </div>

                    <div className="kn-gov__pdf-split">
                      <section className="kn-gov__pdf-pane kn-gov__pdf-pane--page">
                        <header className="kn-gov__pdf-pane-head">
                          <strong>
                            {rtl ? "پیش‌نمایش صفحه" : "Page preview"}
                          </strong>
                          <span>
                            {(pdfPreview?.page || pdfPage).toLocaleString(
                              rtl ? "fa-IR" : "en-US",
                            )}
                          </span>
                        </header>
                        <div
                          className={`kn-gov__pdf-stage${pdfLoading ? " is-loading" : ""}`}
                        >
                          {pdfLoading ? (
                            <div className="kn-gov__spinner-overlay" aria-live="polite">
                              <span className="kn-gov__spinner" aria-hidden="true" />
                              <span>
                                {rtl ? "بارگذاری صفحه…" : "Loading page…"}
                              </span>
                            </div>
                          ) : null}
                          {pdfPreview?.imageDataUrl ? (
                            <div className="kn-gov__pdf-image-wrap">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                className="kn-gov__pdf-page-image"
                                src={pdfPreview.imageDataUrl}
                                alt={
                                  rtl
                                    ? `صفحه ${pdfPreview.page}`
                                    : `Page ${pdfPreview.page}`
                                }
                              />
                              {pdfBrokenBoxes.map((box) => (
                                <button
                                  key={box.key}
                                  type="button"
                                  className="kn-gov__pdf-broken-box"
                                  style={box.style}
                                  title={
                                    rtl
                                      ? "کلیک برای اصلاح این خط"
                                      : "Click to fix this line"
                                  }
                                  disabled={step !== "review" || magicBusy}
                                  onClick={() => openBrokenFixFromPdf(box.text)}
                                />
                  ))}
                </div>
                          ) : pdfPreview?.nativeText ? (
                            <pre className="kn-gov__excerpt kn-gov__excerpt--full kn-gov__preview-body">
                              {pdfPreview.nativeText}
                            </pre>
                          ) : !pdfLoading ? (
                            <p className="kn-gov__empty kn-gov__empty--compact">
                              {rtl
                                ? "پیش‌نمایش صفحه در دسترس نیست. دوباره تلاش کنید."
                                : "Page preview unavailable. Try again."}
                            </p>
                          ) : null}
                        </div>
                      </section>

                      <section className="kn-gov__pdf-pane kn-gov__pdf-pane--ocr">
                        <header className="kn-gov__pdf-pane-head">
                          <strong>{rtl ? "خروجی OCR" : "OCR output"}</strong>
                          <div className="kn-gov__pdf-pane-actions">
                            <button
                              type="button"
                              className="kn-btn kn-btn--secondary kn-btn--sm"
                              disabled={
                                magicBusy ||
                                pdfLoading ||
                                !magicText.trim() ||
                                step !== "review"
                              }
                              onClick={() => void approveMagicPage(false)}
                            >
                              <span className="kn-btn__content">
                                {rtl ? "ذخیره" : "Save"}
                              </span>
                            </button>
                            <button
                              type="button"
                              className="kn-btn kn-btn--primary kn-btn--sm"
                              disabled={
                                magicBusy ||
                                pdfLoading ||
                                !magicText.trim() ||
                                step !== "review" ||
                                !pdfPreview ||
                                pdfPage >= pdfPreview.totalPages
                              }
                              onClick={() => void approveMagicPage(true)}
                            >
                              <span className="kn-btn__content">
                                {rtl ? "ذخیره و ادامه" : "Save & continue"}
                              </span>
                            </button>
                          </div>
                        </header>

                        {brokenOcrSegments.length ? (
                          <div className="kn-gov__broken-chips">
                            {brokenOcrSegments.map((seg) => (
                              <button
                                key={seg.index}
                                type="button"
                                className="kn-gov__broken-chip"
                                disabled={step !== "review" || magicBusy}
                                onClick={() =>
                                  openBrokenFix(seg.index, seg.text)
                                }
                                title={
                                  rtl
                                    ? "کلیک برای دیدن پیشنهاد و ذخیره"
                                    : "Click for suggestion and save"
                                }
                              >
                                <span className="kn-gov__broken-tag">
                                  {rtl ? "خراب" : "broken"}
                                </span>
                                <span className="kn-gov__broken-chip-text">
                                  {seg.text.slice(0, 72)}
                                  {seg.text.length > 72 ? "…" : ""}
                                </span>
                              </button>
                            ))}
                          </div>
                        ) : null}

                        <div
                          className={`kn-gov__ocr-panel${magicBusy ? " is-loading" : ""}`}
                        >
                          {magicBusy ? (
                            <div className="kn-gov__spinner-overlay" aria-live="polite">
                              <span className="kn-gov__spinner" aria-hidden="true" />
                              <span>
                                {rtl ? "در حال آماده‌سازی OCR…" : "Preparing OCR…"}
                              </span>
                            </div>
                          ) : null}

                          <div className="kn-gov__ocr-inline">
                            <div
                              ref={ocrBackdropRef}
                              className="kn-gov__ocr-backdrop"
                              aria-hidden="true"
                            >
                              {ocrSegments.length ? (
                                ocrSegments.map((seg) => (
                                  <div
                                    key={seg.index}
                                    className={`kn-gov__ocr-back-line${
                                      seg.broken ? " is-broken" : ""
                                    }${
                                      filterBrokenOnly && !seg.broken
                                        ? " is-dimmed"
                                        : ""
                                    }`}
                                  >
                                    {seg.text || "\u00a0"}
                                  </div>
                                ))
                              ) : (
                                <div className="kn-gov__ocr-back-line is-placeholder">
                                  {"\u00a0"}
                                </div>
                              )}
                            </div>
                            <textarea
                              ref={ocrInputRef}
                              className="kn-gov__ocr-inline-input"
                              value={magicText}
                              onChange={(e) => {
                                const next = e.target.value;
                                setMagicText(next);
                                if (pdfPreview?.page) {
                                  ocrByPageRef.current[pdfPreview.page] = next;
                                }
                              }}
                              onScroll={syncOcrScroll}
                              placeholder={
                                rtl
                                  ? "خروجی OCR اینجا می‌آید — همین‌جا ویرایش کنید"
                                  : "OCR output appears here — edit inline"
                              }
                              spellCheck={false}
                              readOnly={step !== "review" || magicBusy}
                            />
                          </div>
                        </div>
                        <p className="kn-gov__native-note">
                          {rtl
                            ? "خطوط خراب در PDF و OCR هایلایت‌اند — کلیک کنید تا پیشنهاد را ببینید، ویرایش و ذخیره کنید (همان صفحه). ✎ پیشنهاد کل صفحه را همین‌جا می‌گذارد."
                            : "Broken lines are highlighted on the PDF and in OCR — click for a suggestion, edit, and save (same page). ✎ drops the full-page suggestion here."}
                        </p>
      </section>
                    </div>
                  </div>
                ) : step === "review" ? (
                  <label className="kn-gov__field kn-gov__field--full">
                    <span className="kn-gov__label">
                      {rtl ? "متن سند (قابل ویرایش)" : "Document text (editable)"}
                    </span>
                    <textarea
                      className="kn-gov__preview-editor"
                      value={editText}
                      onChange={(e) => setEditText(e.target.value)}
                      rows={16}
                    />
                  </label>
                ) : (
                  <pre className="kn-gov__excerpt kn-gov__excerpt--full kn-gov__preview-body kn-gov__modal-content">
                    {active.text || (rtl ? "متن خالی است" : "Empty text")}
                  </pre>
                )}

                {step === "publish" && active.versionHistory?.length ? (
                  <p className="kn-gov__versions">
                    {rtl ? "نسخه‌ها: " : "Versions: "}
                    {active.versionHistory
                      .map((v) => `v${v.version}`)
                      .join(rtl ? "، " : ", ")}
                  </p>
                ) : null}
              </div>

              <div className="kn-gov__modal-footer">
                <button
                  type="button"
                  className="kn-btn kn-btn--secondary kn-btn--sm"
                  onClick={() => setModalOpen(false)}
                >
                  <span className="kn-btn__content">
                    {rtl ? "بستن" : "Close"}
                  </span>
                </button>

                {step === "review" ? (
                  <>
                    <button
                      type="button"
                      className="kn-btn kn-btn--secondary kn-btn--sm"
                      disabled={busy}
                      onClick={() => void saveEdit()}
                    >
                      <span className="kn-btn__content">
                        {rtl ? "ذخیره متن" : "Save text"}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="kn-btn kn-btn--primary kn-btn--sm"
                      disabled={
                        busy ||
                        (!editText.trim() &&
                          !(active && isOcrPending(active)) &&
                          !active?.storedFileName)
                      }
                      onClick={async () => {
                        await saveEdit("in_review");
                        setModalOpen(false);
                      }}
                    >
                      <span className="kn-btn__content">
                        {rtl ? "ارسال به تأیید" : "Send for approval"}
                      </span>
                    </button>
                  </>
                ) : null}

                {step === "approve" ? (
                  <>
                    <button
                      type="button"
                      className="kn-btn kn-btn--secondary kn-btn--sm"
                      disabled={busy}
                      onClick={async () => {
                        await transition(active.id, "draft");
                        setModalOpen(false);
                      }}
                    >
                      <span className="kn-btn__content">
                        {rtl ? "بازگشت به پیش‌نویس" : "Back to draft"}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="kn-btn kn-btn--primary kn-btn--sm"
                      disabled={busy}
                      onClick={async () => {
                        await transition(active.id, "approved");
                        setModalOpen(false);
                      }}
                    >
                      <span className="kn-btn__content">
                        {rtl ? "تأیید و ادامه" : "Approve & continue"}
                      </span>
                    </button>
                  </>
                ) : null}

                {step === "publish" && active.governance.status === "approved" ? (
                  <button
                    type="button"
                    className="kn-btn kn-btn--primary kn-btn--sm"
                    disabled={busy}
                    onClick={async () => {
                      await transition(active.id, "published");
                      setModalOpen(false);
                    }}
                  >
                    <span className="kn-btn__content">
                      {rtl ? "انتشار" : "Publish"}
                    </span>
                  </button>
                ) : null}

                {step === "publish" && active.governance.status === "published" ? (
                  <>
                    <button
                      type="button"
                      className="kn-btn kn-btn--secondary kn-btn--sm"
                      disabled={busy}
                      onClick={async () => {
                        await transition(active.id, "deprecated");
                        setModalOpen(false);
                      }}
                    >
                      <span className="kn-btn__content">
                        {rtl ? "منسوخ" : "Deprecate"}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="kn-btn kn-btn--secondary kn-btn--sm"
                      disabled={busy}
                      onClick={async () => {
                        await transition(active.id, "revoked");
                        setModalOpen(false);
                      }}
                    >
                      <span className="kn-btn__content">
                        {rtl ? "لغو انتشار" : "Revoke"}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="kn-btn kn-btn--primary kn-btn--sm"
                      onClick={() => {
                        setModalOpen(false);
                        router.push("/knowledge");
                      }}
                    >
                      <span className="kn-btn__content">
                        {rtl ? "تنظیم دسترسی" : "Configure access"}
                      </span>
                    </button>
                  </>
                ) : null}
              </div>
            </div>

            {fixModal ? (
              <div
                className="kn-gov__fix-backdrop"
                role="presentation"
                onClick={(e) => {
                  e.stopPropagation();
                  if (!fixBusy) setFixModal(null);
                }}
              >
                <div
                  className="kn-gov__fix-modal"
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="kn-gov-fix-title"
                  onClick={(e) => e.stopPropagation()}
                >
                  <header className="kn-gov__fix-modal-head">
                    <h3 id="kn-gov-fix-title">
                      {rtl ? "اصلاح خط خراب" : "Fix broken line"}
                    </h3>
                    <button
                      type="button"
                      className="kn-gov__modal-close"
                      disabled={fixBusy}
                      onClick={() => setFixModal(null)}
                      aria-label={rtl ? "بستن" : "Close"}
                    >
                      ×
                    </button>
                  </header>
                  <div className="kn-gov__fix-modal-body">
                    <label className="kn-gov__field">
                      <span className="kn-gov__label">
                        {rtl ? "متن خراب" : "Broken text"}
                      </span>
                      <div className="kn-gov__fix-broken">{fixModal.brokenText}</div>
                    </label>
                    <label className="kn-gov__field">
                      <span className="kn-gov__label">
                        {rtl ? "پیشنهاد اصلاح" : "Suggested fix"}
                      </span>
        <textarea
                        className="kn-gov__preview-editor"
                        rows={5}
                        value={fixModal.suggestion}
                        disabled={fixBusy}
                        onChange={(e) =>
                          setFixModal((prev) =>
                            prev
                              ? { ...prev, suggestion: e.target.value }
                              : prev,
                          )
                        }
                      />
                    </label>
                    <p className="kn-gov__native-note">
                      {rtl
                        ? "پس از ذخیره روی همین صفحه می‌مانید. ✎ زیر پیشنهاد کل صفحه را تازه می‌کند."
                        : "After save you stay on this page. ✎ above refreshes the full-page OCR suggestion."}
                    </p>
                  </div>
                  <footer className="kn-gov__fix-modal-foot">
                    <button
                      type="button"
                      className="kn-btn kn-btn--secondary kn-btn--sm"
                      disabled={fixBusy}
                      onClick={() => setFixModal(null)}
                    >
                      <span className="kn-btn__content">
                        {rtl ? "انصراف" : "Cancel"}
                      </span>
          </button>
                    <button
                      type="button"
                      className="kn-btn kn-btn--secondary kn-btn--sm"
                      disabled={fixBusy || magicBusy || !activeId || !pdfPreview}
                      onClick={async () => {
                        if (!activeId || !pdfPreview) return;
                        const text = await runPageOcr(
                          activeId,
                          pdfPreview.page,
                          true,
                        );
                        const lines = segmentPersianText(text || "");
                        const hit =
                          lines[fixModal.lineIndex]?.text ||
                          lines.find((l) => !l.broken)?.text ||
                          text;
                        setFixModal((prev) =>
                          prev
                            ? { ...prev, suggestion: hit || prev.suggestion }
                            : prev,
                        );
                      }}
                    >
                      <span className="kn-btn__content">
                        {rtl ? "پیشنهاد ✎" : "Suggest ✎"}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="kn-btn kn-btn--primary kn-btn--sm"
                      disabled={fixBusy || !fixModal.suggestion.trim()}
                      onClick={() => void saveBrokenFix()}
                    >
                      <span className="kn-btn__content">
                        {fixBusy
                          ? rtl
                            ? "در حال ذخیره…"
                            : "Saving…"
                          : rtl
                            ? "ذخیره"
                            : "Save"}
                      </span>
                    </button>
                  </footer>
        </div>
              </div>
            ) : null}
          </div>
        ) : null}

        <ShareUploadModal
          open={Boolean(shareFor)}
          uploadId={shareFor?.id || ""}
          uploadTitle={shareFor?.title || ""}
          initialShares={shareFor?.shares || []}
          rtl={rtl}
          onClose={() => setShareFor(null)}
          onSaved={(shares) => {
            if (!shareFor) return;
            setItems((prev) =>
              prev.map((it) =>
                it.id === shareFor.id ? { ...it, shares } : it,
              ),
            );
          }}
        />
      </div>
    </div>
  );
}
