"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";

export type VisitorInfo = {
  name: string;
  contact: string;
};

type TaxonomyPathAnalysis = {
  taxonomyTree: string;
  staffInitialTaxonomy: string;
  finalTaxonomy: string;
  inferredCorrectTaxonomy: string;
  staffCorrected: boolean;
  wrongPathThenRecovered: boolean;
  routingAnomaly: boolean;
  summaryFa: string;
  summaryEn: string;
  changeEvents: Array<{
    kind: "taxonomy" | "department" | "status";
    from: string;
    to: string;
    at?: string;
    statusName?: string;
    departmentName?: string;
  }>;
  visitedStatuses: string[];
};

type DidbanSample = {
  caseId: string;
  cookieId?: number;
  trackingNo?: string;
  inquiryText: string;
  didbanTaxonomy: string;
  taxonomyTree?: string;
  subjectClassName?: string;
  subjectName?: string;
  departmentName?: string;
  visitorName: string;
  visitorContact: string;
  nationalCode?: string;
  requestDate?: string;
  taxonomyPath?: TaxonomyPathAnalysis;
  source: "live-sql";
};

type TaxonomySuggestion = {
  taxonomy: string;
  rationale?: string;
  confidence?: number;
  provider: string;
};

type Props = {
  dir?: "rtl" | "ltr";
  title?: string;
  nameLabel?: string;
  contactLabel?: string;
  submitLabel?: string;
  doneLabel?: string;
  initial?: Partial<VisitorInfo>;
  completed?: boolean;
  onSubmit: (info: VisitorInfo) => void;
  showTaxonomyDemo?: boolean;
};

function formatDisplayDate(value: string | undefined, fa: boolean): string {
  if (!value?.trim()) return "";
  const raw = value.trim();
  const parsed = /^\d{4}-\d{2}-\d{2}/.test(raw)
    ? new Date(`${raw.slice(0, 10)}T12:00:00`)
    : new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw;
  return new Intl.DateTimeFormat(fa ? "fa-IR" : "en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  }).format(parsed);
}

const FA_DIGITS = "۰۱۲۳۴۵۶۷۸۹";
const EN_DIGITS = "0123456789";

function toFaDigits(value: string): string {
  return value.replace(/\d/g, (d) => FA_DIGITS[Number(d)] ?? d);
}

function toEnDigits(value: string): string {
  return value.replace(/[۰-۹]/g, (d) => {
    const i = FA_DIGITS.indexOf(d);
    return i >= 0 ? EN_DIGITS[i] : d;
  });
}

/** IR phone without leading + (avoids RTL plus flip); keep email as-is. */
function formatContactDisplay(value: string, fa: boolean): string {
  const raw = value.replace(/[\u200e\u200f\u202a-\u202e]/g, "").trim();
  if (!raw) return "";
  if (raw.includes("@")) return raw.toLowerCase();
  let digits = toEnDigits(raw).replace(/[\s\-()]/g, "").replace(/^\+/, "");
  digits = digits.replace(/\D/g, "");
  if (digits.startsWith("98") && digits.length >= 12) {
    digits = `0${digits.slice(2)}`;
  } else if (digits.startsWith("9") && digits.length === 10) {
    digits = `0${digits}`;
  }
  return fa ? toFaDigits(digits) : digits;
}

function formatIdDisplay(value: string, fa: boolean): string {
  const digits = toEnDigits(value).replace(/\D/g, "");
  if (!digits) return value.trim();
  return fa ? toFaDigits(digits) : digits;
}

export function CollectVisitorForm({
  dir = "rtl",
  title,
  nameLabel,
  contactLabel,
  submitLabel,
  doneLabel,
  initial,
  completed = false,
  onSubmit,
  showTaxonomyDemo = true,
}: Props) {
  const fa = dir === "rtl";
  const [name, setName] = useState(initial?.name || "");
  const [contact, setContact] = useState(initial?.contact || "");
  const [inquiry, setInquiry] = useState("");
  const [caseNumber, setCaseNumber] = useState("");
  const [trackingNo, setTrackingNo] = useState("");
  const [requestDate, setRequestDate] = useState("");
  const [department, setDepartment] = useState("");
  const [taxonomyTree, setTaxonomyTree] = useState("");
  const [staffInitialTaxonomy, setStaffInitialTaxonomy] = useState("");
  const [didbanTaxonomy, setDidbanTaxonomy] = useState("");
  const [inferredCorrect, setInferredCorrect] = useState("");
  const [lexicalTaxonomy, setLexicalTaxonomy] = useState("");
  const [openaiTaxonomy, setOpenaiTaxonomy] = useState("");
  const [lexicalRationale, setLexicalRationale] = useState("");
  const [openaiRationale, setOpenaiRationale] = useState("");
  const [pathAnalysis, setPathAnalysis] = useState<TaxonomyPathAnalysis | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [sample, setSample] = useState<DidbanSample | null>(null);
  const [subjectFilter, setSubjectFilter] = useState("");
  const [subjectOptions, setSubjectOptions] = useState<
    Array<{ subjectId: number; subjectName: string; count: number }>
  >([]);
  const [subjectPeriodMonths, setSubjectPeriodMonths] = useState(24);
  const [demoBusy, setDemoBusy] = useState<"random" | "suggest" | null>(null);
  const [lexicalPending, setLexicalPending] = useState(false);
  const [modelPending, setModelPending] = useState(false);
  const [demoError, setDemoError] = useState<string | null>(null);
  const rootRef = useRef<HTMLFormElement | null>(null);

  useEffect(() => {
    if (!showTaxonomyDemo) return;
    void (async () => {
      try {
        const res = await fetch("/api/taxonomy-inquiries/sample", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "subjects" }),
        });
        const data = (await res.json()) as {
          subjects?: Array<{
            subjectId: number;
            subjectName: string;
            count: number;
          }>;
          periodMonths?: number;
        };
        if (res.ok && Array.isArray(data.subjects)) {
          setSubjectOptions(
            [...data.subjects].sort(
              (a, b) =>
                b.count - a.count ||
                a.subjectName.localeCompare(b.subjectName, "fa"),
            ),
          );
          if (typeof data.periodMonths === "number") {
            setSubjectPeriodMonths(data.periodMonths);
          }
        }
      } catch {
        /* dropdown stays empty — random-any still works */
      }
    })();
  }, [showTaxonomyDemo]);

  useEffect(() => {
    rootRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [
    sample,
    demoBusy,
    name,
    contact,
    inquiry,
    caseNumber,
    trackingNo,
    requestDate,
    department,
    didbanTaxonomy,
    lexicalTaxonomy,
    openaiTaxonomy,
    pathAnalysis,
  ]);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const n = name.trim();
    const c = contact.trim();
    if (n.length < 2 || c.length < 3) {
      setError(
        fa
          ? "نام و اطلاعات تماس را کامل وارد کنید."
          : "Please enter your name and contact details.",
      );
      return;
    }
    setError(null);
    onSubmit({ name: n, contact: c });
  }

  async function loadRandomDidban() {
    setDemoBusy("random");
    setDemoError(null);
    setLexicalTaxonomy("");
    setOpenaiTaxonomy("");
    setLexicalRationale("");
    setOpenaiRationale("");
    try {
      const res = await fetch("/api/taxonomy-inquiries/sample", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "random",
          ...(subjectFilter.trim()
            ? { subjectName: subjectFilter.trim() }
            : {}),
        }),
      });
      const data = (await res.json()) as {
        sample?: DidbanSample;
        error?: string;
      };
      if (!res.ok || !data.sample) {
        throw new Error(data.error || "Could not load Didban sample.");
      }
      const s = data.sample;
      const path = s.taxonomyPath || null;
      setSample(s);
      setName(s.visitorName || "");
      setContact(formatContactDisplay(s.visitorContact || "", fa));
      setInquiry(s.inquiryText || "");
      setCaseNumber(formatIdDisplay(String(s.cookieId ?? s.caseId ?? ""), fa));
      setTrackingNo(formatIdDisplay(s.trackingNo || "", fa));
      setRequestDate(formatDisplayDate(s.requestDate, fa));
      setDepartment(s.departmentName || "");
      setTaxonomyTree(path?.taxonomyTree || s.taxonomyTree || "");
      setStaffInitialTaxonomy(
        path?.staffInitialTaxonomy || s.didbanTaxonomy || "",
      );
      setDidbanTaxonomy(path?.finalTaxonomy || s.didbanTaxonomy || "");
      setInferredCorrect(
        path?.inferredCorrectTaxonomy ||
          path?.finalTaxonomy ||
          s.didbanTaxonomy ||
          "",
      );
      setPathAnalysis(path);
      setError(null);
    } catch (err) {
      setDemoError(
        err instanceof Error
          ? err.message
          : fa
            ? "خطا در خواندن دیده‌بان"
            : "Failed to read Didban",
      );
    } finally {
      setDemoBusy(null);
    }
  }

  async function suggestTaxonomy() {
    const text = inquiry.trim() || sample?.inquiryText || "";
    if (!text) {
      setDemoError(
        fa
          ? "اول یک پرونده تصادفی از دیده‌بان بگیرید."
          : "Load a live Didban case first.",
      );
      return;
    }
    setDemoError(null);
    setLexicalTaxonomy("");
    setLexicalRationale("");
    setOpenaiTaxonomy("");
    setOpenaiRationale(
      fa ? "در حال استنتاج مدل…" : "Model inference in progress…",
    );

    const sharedBody = {
      action: "suggest" as const,
      inquiryText: text,
      didbanCaseId: sample?.caseId,
      didbanTaxonomy: didbanTaxonomy || sample?.didbanTaxonomy,
      taxonomyTree: taxonomyTree || sample?.taxonomyTree,
      staffInitialTaxonomy:
        staffInitialTaxonomy || sample?.taxonomyPath?.staffInitialTaxonomy,
      inferredCorrectTaxonomy:
        inferredCorrect || sample?.taxonomyPath?.inferredCorrectTaxonomy,
      pathSummary: fa ? pathAnalysis?.summaryFa : pathAnalysis?.summaryEn,
      subjectName: sample?.subjectName,
      departmentName: department || sample?.departmentName,
      visitorName: name.trim() || sample?.visitorName,
      visitorContact: contact.trim() || sample?.visitorContact,
    };

    // Fire both in parallel — paint each field as soon as that engine answers.
    setLexicalPending(true);
    setModelPending(true);

    void (async () => {
      try {
        const res = await fetch("/api/taxonomy-inquiries/sample", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...sharedBody,
            engine: "lexical",
            persist: false,
          }),
        });
        const data = (await res.json()) as {
          suggestion?: TaxonomySuggestion | null;
          error?: string;
        };
        if (!res.ok || !data.suggestion) {
          throw new Error(data.error || "Linguistic suggest failed.");
        }
        setLexicalTaxonomy(data.suggestion.taxonomy || "");
        setLexicalRationale(data.suggestion.rationale || "");
      } catch (err) {
        setLexicalRationale(
          err instanceof Error
            ? err.message
            : fa
              ? "خطا در استنتاج زبانی"
              : "Linguistic suggest failed",
        );
      } finally {
        setLexicalPending(false);
      }
    })();

    void (async () => {
      try {
        const res = await fetch("/api/taxonomy-inquiries/sample", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...sharedBody,
            engine: "openai",
            persist: true,
          }),
        });
        const data = (await res.json()) as {
          suggestion?: TaxonomySuggestion | null;
          error?: string;
        };
        if (!res.ok) {
          throw new Error(data.error || "Model suggest failed.");
        }
        if (!data.suggestion) {
          setOpenaiTaxonomy("");
          setOpenaiRationale(
            data.error ||
              (fa
                ? "مدل در دسترس نبود یا پیکربندی نشده است."
                : "Model unavailable or not configured."),
          );
          return;
        }
        setOpenaiTaxonomy(data.suggestion.taxonomy || "");
        setOpenaiRationale(data.suggestion.rationale || "");
      } catch (err) {
        setOpenaiTaxonomy("");
        setOpenaiRationale(
          err instanceof Error
            ? err.message
            : fa
              ? "خطا در استنتاج مدل"
              : "Model suggest failed",
        );
      } finally {
        setModelPending(false);
      }
    })();
  }

  return (
    <form
      ref={rootRef}
      className={`cv-form${completed ? " cv-form--done" : ""}${sample ? " cv-form--loaded" : ""}`}
      dir={dir}
      data-testid={completed ? "collect-form-done" : "collect-form"}
      onSubmit={handleSubmit}
    >
      <header className="cv-form__header">
        <strong className="cv-form__title">
          {title ||
            (fa ? "اطلاعات تماس مراجع" : "Visitor contact details")}
        </strong>
        {completed ? (
          <span className="cv-form__badge">
            {doneLabel || (fa ? "ثبت‌شده" : "Saved")}
          </span>
        ) : (
          <span className="cv-form__badge cv-form__badge--accent">
            {fa ? "جمع‌آوری اطلاعات" : "Collect"}
          </span>
        )}
      </header>

      {showTaxonomyDemo ? (
        <div
          className="cv-form__taxonomy-actions"
          data-testid="collect-taxonomy-demo"
        >
          <label className="cv-form__subject-filter">
            {fa ? "موضوع درخواست (دسته)" : "Request subject"}
            <select
              value={subjectFilter}
              onChange={(e) => setSubjectFilter(e.target.value)}
              disabled={demoBusy !== null}
            >
              <option value="">
                {fa
                  ? "همه — انتخاب تصادفی بدون فیلتر"
                  : "Any — fully random"}
              </option>
              {subjectOptions.map((s) => (
                <option key={s.subjectId} value={s.subjectName}>
                  {`${s.count.toLocaleString(fa ? "fa-IR" : "en-US")} — ${s.subjectName}`}
                </option>
              ))}
            </select>
            <span className="cv-form__hint">
              {fa
                ? `مرتب‌سازی بر اساس تعداد پرونده (بیشتر ← کمتر) · فقط ${subjectPeriodMonths} ماه اخیر`
                : `Sorted by case count (high → low) · last ${subjectPeriodMonths} months only`}
            </span>
          </label>
          <button
            type="button"
            className="cv-form__secondary"
            disabled={demoBusy !== null}
            onClick={() => void loadRandomDidban()}
          >
            {demoBusy === "random"
              ? fa
                ? "در حال خواندن…"
                : "Reading…"
              : subjectFilter.trim()
                ? fa
                  ? "تصادفی از این دسته"
                  : "Random in category"
                : fa
                  ? "انتخاب تصادفی از دیده‌بان"
                  : "Random from Didban"}
          </button>
        </div>
      ) : null}

      {demoError ? (
        <p className="cv-form__error" role="alert">
          {demoError}
        </p>
      ) : null}

      <div className="cv-form__section">
        <p className="cv-form__section-label">
          {fa ? "مراجع" : "Visitor"}
        </p>
        <div className="cv-form__row">
          <label>
            {nameLabel || (fa ? "نام و نام خانوادگی" : "Full name")}
            <input
              className="cv-form__rtl"
              dir={fa ? "rtl" : "ltr"}
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="name"
              required
              placeholder={fa ? "از دیده‌بان پر می‌شود" : "Filled from Didban"}
            />
          </label>
          <label>
            {contactLabel || (fa ? "تلفن یا ایمیل" : "Phone or email")}
            <input
              className="cv-form__ltr"
              dir="ltr"
              inputMode="tel"
              value={contact}
              onChange={(e) =>
                setContact(formatContactDisplay(e.target.value, fa))
              }
              autoComplete="tel"
              required
              placeholder={fa ? "۰۹۱۲۳۴۵۶۷۸۹" : "09123456789"}
            />
          </label>
        </div>
      </div>

      <div className="cv-form__section">
        <p className="cv-form__section-label">
          {fa ? "پرونده دیده‌بان" : "Didban case"}
        </p>
        <div className="cv-form__row cv-form__row--2x2">
          <label>
            {fa ? "شماره پرونده" : "Case number"}
            <input
              className="cv-form__ltr"
              dir="ltr"
              inputMode="numeric"
              value={caseNumber}
              onChange={(e) =>
                setCaseNumber(formatIdDisplay(e.target.value, fa))
              }
              placeholder={fa ? "مثلاً ۳۴۴۶۰" : "e.g. 34460"}
            />
          </label>
          <label>
            {fa ? "کد پیگیری" : "Tracking code"}
            <input
              className="cv-form__ltr"
              dir="ltr"
              inputMode="numeric"
              value={trackingNo}
              onChange={(e) =>
                setTrackingNo(formatIdDisplay(e.target.value, fa))
              }
              placeholder={fa ? "مثلاً ۵۰۰۱۳۱۷۲۶" : "e.g. 500131726"}
            />
          </label>
          <label>
            {fa ? "تاریخ درخواست" : "Request date"}
            <input
              className="cv-form__rtl"
              dir={fa ? "rtl" : "ltr"}
              value={requestDate}
              onChange={(e) => setRequestDate(e.target.value)}
              placeholder={fa ? "مثلاً ۱۹ خرداد ۱۴۰۰" : "Persian date"}
            />
          </label>
          <label>
            {fa ? "واحد" : "Department"}
            <input
              className="cv-form__rtl"
              dir={fa ? "rtl" : "ltr"}
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              placeholder={fa ? "واحد سازمانی" : "Department"}
            />
          </label>
        </div>
        <label className="cv-form__inquiry">
          {fa ? "متن درخواست" : "Inquiry text"}
          <textarea
            className="cv-form__rtl"
            dir={fa ? "rtl" : "ltr"}
            rows={3}
            value={inquiry}
            onChange={(e) => setInquiry(e.target.value)}
            placeholder={
              fa
                ? "پس از انتخاب تصادفی اینجا نمایش داده می‌شود"
                : "Filled after random pick"
            }
          />
        </label>
      </div>

      <div className="cv-form__section">
        <p className="cv-form__section-label">
          {fa ? "طبقه‌بندی انسانی دیده‌بان" : "Human Didban taxonomy"}
        </p>
        <label className="cv-form__inquiry">
          {fa
            ? "مسیر درخت (انتخاب کارشناس در دیده‌بان)"
            : "Tree path (staff choice in Didban)"}
          <textarea
            className="cv-form__field--tree cv-form__rtl"
            dir={fa ? "rtl" : "ltr"}
            rows={3}
            value={taxonomyTree}
            onChange={(e) => setTaxonomyTree(e.target.value)}
            placeholder={
              fa
                ? "حوزه › ماهیت › گروه › کلاس › موضوع"
                : "Zone › Nature › Group › Class › Subject"
            }
          />
        </label>
        {taxonomyTree ? (
          <ol className="cv-form__tree-crumbs" aria-label={fa ? "سطوح درخت" : "Tree levels"}>
            {taxonomyTree
              .split(/\s*[›>]\s*/)
              .map((part) => part.trim())
              .filter(Boolean)
              .map((part, i) => (
                <li key={`${part}-${i}`}>
                  <span className="cv-form__tree-level">
                    {fa
                      ? ["حوزه", "ماهیت", "گروه", "کلاس", "موضوع"][i] ||
                        `سطح ${i + 1}`
                      : ["Zone", "Nature", "Group", "Class", "Subject"][i] ||
                        `L${i + 1}`}
                  </span>
                  <span className="cv-form__tree-value">{part}</span>
                </li>
              ))}
          </ol>
        ) : null}
        <div className="cv-form__stack">
          <label>
            {fa
              ? "انتخاب اول انسان (اولین CookieFlow)"
              : "Human first pick (first CookieFlow)"}
            <input
              className="cv-form__field--warn cv-form__rtl"
              dir={fa ? "rtl" : "ltr"}
              value={staffInitialTaxonomy}
              onChange={(e) => setStaffInitialTaxonomy(e.target.value)}
              placeholder={fa ? "ثبت اول در کارتابل" : "First CookieFlow label"}
            />
          </label>
          <label>
            {fa
              ? "اصلاح‌شده با مسیر واقعی کارتابل"
              : "Corrected by real workflow path"}
            <input
              className="cv-form__field--db cv-form__rtl"
              dir={fa ? "rtl" : "ltr"}
              value={inferredCorrect}
              onChange={(e) => setInferredCorrect(e.target.value)}
              placeholder={fa ? "پس از یافتن مسیر درست" : "After true path found"}
            />
          </label>
          <p className="cv-form__hint">
            {fa
              ? "آخرین طبقه روی گام‌هایی که درخواست واقعاً رفت تا مسیر درست پیدا شد (اصلاح انسانی در جریان رسیدگی)."
              : "Last taxonomy on the steps the request actually took until the correct path was found (human correction in handling)."}
          </p>
          <label>
            {fa ? "نهایی ذخیره‌شده روی Cookie" : "Final stored on Cookie"}
            <input
              className="cv-form__field--db cv-form__rtl"
              dir={fa ? "rtl" : "ltr"}
              value={didbanTaxonomy}
              onChange={(e) => setDidbanTaxonomy(e.target.value)}
              placeholder={fa ? "کلاس · موضوع" : "Class · Subject"}
            />
          </label>
        </div>
        <p className="cv-form__section-label" style={{ marginTop: 4 }}>
          {fa ? "استنتاج مدل‌ها از متن درخواست" : "Model inferences from inquiry text"}
        </p>
        <div className="cv-form__stack">
          <label>
            {fa
              ? `استنتاج زبانی${lexicalPending ? "…" : ""}`
              : `Linguistic inference${lexicalPending ? "…" : ""}`}
            <textarea
              className="cv-form__field--lex cv-form__rtl"
              dir={fa ? "rtl" : "ltr"}
              rows={2}
              value={lexicalTaxonomy}
              onChange={(e) => setLexicalTaxonomy(e.target.value)}
              placeholder={
                lexicalPending
                  ? fa
                    ? "در حال استنتاج زبانی…"
                    : "Linguistic inference…"
                  : fa
                    ? "پس از پیشنهاد اینجا می‌آید"
                    : "Filled after suggest"
              }
            />
          </label>
          {lexicalRationale ? (
            <p className="cv-form__hint" dir={fa ? "rtl" : "ltr"}>
              {fa ? "دلیل زبانی: " : "Linguistic rationale: "}
              {lexicalRationale}
            </p>
          ) : null}
          <label>
            {fa
              ? `استنتاج مدل${modelPending ? "…" : ""}`
              : `Model inference${modelPending ? "…" : ""}`}
            <textarea
              className="cv-form__field--model cv-form__rtl"
              dir={fa ? "rtl" : "ltr"}
              rows={2}
              value={openaiTaxonomy}
              onChange={(e) => setOpenaiTaxonomy(e.target.value)}
              placeholder={
                modelPending
                  ? fa
                    ? "در حال استنتاج مدل…"
                    : "Model inference…"
                  : fa
                    ? "اگر مدل فعال باشد اینجا می‌آید"
                    : "Filled when model is enabled"
              }
            />
          </label>
          {openaiRationale ? (
            <p className="cv-form__hint" dir={fa ? "rtl" : "ltr"}>
              {fa ? "دلیل مدل: " : "Model rationale: "}
              {openaiRationale}
            </p>
          ) : null}
        </div>
      </div>

      {pathAnalysis ? (
        <div
          className={`cv-form__section cv-form__report${
            pathAnalysis.routingAnomaly ? " cv-form__report--anomaly" : ""
          }`}
        >
          <p className="cv-form__section-label">
            {fa ? "گزارش مسیر و اصلاح طبقه‌بندی" : "Path & taxonomy correction"}
          </p>
          <div className="cv-form__badges">
            {pathAnalysis.staffCorrected ? (
              <span className="cv-form__pill cv-form__pill--warn">
                {fa ? "طبقه‌بندی اولیه غلط بود" : "Initial taxonomy wrong"}
              </span>
            ) : (
              <span className="cv-form__pill cv-form__pill--ok">
                {fa ? "اولیه ≈ نهایی" : "Initial ≈ final"}
              </span>
            )}
            {pathAnalysis.wrongPathThenRecovered ? (
              <span className="cv-form__pill cv-form__pill--warn">
                {fa
                  ? "انحراف مسیر سپس بازگشت/اصلاح"
                  : "Wrong branch then recovered"}
              </span>
            ) : null}
          </div>
          <p className="cv-form__report-text">
            {fa ? pathAnalysis.summaryFa : pathAnalysis.summaryEn}
          </p>
          {pathAnalysis.visitedStatuses.length ? (
            <p className="cv-form__hint">
              {fa ? "وضعیت‌های طی‌شده: " : "Statuses visited: "}
              {pathAnalysis.visitedStatuses.join(" ← ")}
            </p>
          ) : null}
          {pathAnalysis.changeEvents.length ? (
            <ul className="cv-form__events">
              {pathAnalysis.changeEvents.slice(0, 8).map((ev, i) => (
                <li key={`${ev.kind}-${i}`}>
                  <strong>
                    {ev.kind === "taxonomy"
                      ? fa
                        ? "طبقه"
                        : "Taxonomy"
                      : ev.kind === "department"
                        ? fa
                          ? "واحد"
                          : "Dept"
                        : fa
                          ? "وضعیت"
                          : "Status"}
                  </strong>
                  {`: ${ev.from} → ${ev.to}`}
                  {ev.statusName ? ` (${ev.statusName})` : ""}
                </li>
              ))}
            </ul>
          ) : null}
          <div className="cv-form__compare">
            <p>
              <span>{fa ? "انسان — اول" : "Human — first"}</span>
              <strong>{staffInitialTaxonomy || "—"}</strong>
            </p>
            <p>
              <span>{fa ? "انسان — اصلاح مسیر" : "Human — path fix"}</span>
              <strong>{inferredCorrect || "—"}</strong>
            </p>
            <p>
              <span>{fa ? "انسان — نهایی Cookie" : "Human — Cookie final"}</span>
              <strong>{didbanTaxonomy || "—"}</strong>
            </p>
            {(lexicalTaxonomy || openaiTaxonomy) && (
              <>
                <p>
                  <span>{fa ? "استنتاج زبانی" : "Linguistic"}</span>
                  <strong>{lexicalTaxonomy || "—"}</strong>
                </p>
                <p>
                  <span>{fa ? "استنتاج مدل" : "Model"}</span>
                  <strong>{openaiTaxonomy || "—"}</strong>
                </p>
              </>
            )}
          </div>
        </div>
      ) : null}

      {error ? (
        <p className="cv-form__error" role="alert">
          {error}
        </p>
      ) : null}

      {!completed ? (
        <div className="cv-form__footer-actions">
          <button type="submit" className="cv-form__submit">
            {submitLabel || (fa ? "ثبت و ادامه" : "Save & continue")}
          </button>
          {showTaxonomyDemo ? (
            <button
              type="button"
              className="cv-form__secondary cv-form__secondary--primary"
              disabled={
                demoBusy === "random" ||
                !inquiry.trim() ||
                lexicalPending ||
                modelPending
              }
              onClick={() => void suggestTaxonomy()}
            >
              {lexicalPending || modelPending
                ? fa
                  ? lexicalPending && modelPending
                    ? "در حال پیشنهاد…"
                    : lexicalPending
                      ? "زبانی آماده شد — مدل…"
                      : "مدل در حال پاسخ…"
                  : lexicalPending && modelPending
                    ? "Suggesting…"
                    : lexicalPending
                      ? "Linguistic done — model…"
                      : "Model still running…"
                : fa
                  ? "پیشنهاد طبقه‌بندی مدل"
                  : "Model taxonomy suggestion"}
            </button>
          ) : null}
        </div>
      ) : null}
    </form>
  );
}
