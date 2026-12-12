"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale } from "@/lib/i18n/locale";
import { DatabaseSources } from "./DatabaseSources";
import { Governance } from "./Governance";
import "./governance.css";
import "./database-sources.css";

export type SourceAddKind =
  | "website"
  | "file"
  | "article"
  | "faq"
  | "database";

const KIND_META: Record<
  SourceAddKind,
  {
    faTitle: string;
    enTitle: string;
    faDesc: string;
    enDesc: string;
    faTip: string;
    enTip: string;
    faGuide: string[];
    enGuide: string[];
    lockedSource?: "faq" | "circular" | "law";
    defaultCategories?: string;
  }
> = {
  website: {
    faTitle: "افزودن وب‌سایت",
    enTitle: "Add website",
    faDesc:
      "آدرس وب‌سایت دانش سازمانی را ثبت کنید تا در مسیر بررسی → تأیید → انتشار قرار گیرد.",
    enDesc:
      "Register an organizational knowledge website URL for review → approve → publish.",
    faTip:
      "آدرس کامل (https://…) را وارد کنید. محتوا به‌صورت پیش‌نویس ذخیره می‌شود و قبل از استفاده در چت باید منتشر شود.",
    enTip:
      "Enter a full URL (https://…). Content is saved as a draft and must be published before chat uses it.",
    faGuide: [
      "آدرس معتبر وب‌سایت یا صفحه بخشنامه را وارد کنید.",
      "عنوان و دسته‌ها را مشخص کنید تا ACL درست کار کند.",
      "پس از ذخیره، سند در صف «بررسی» دیده می‌شود.",
      "فقط پس از انتشار در پاسخ‌های چت استفاده می‌شود.",
    ],
    enGuide: [
      "Enter a valid website or circular page URL.",
      "Set title and categories for ACL filtering.",
      "After save, the draft appears in Review.",
      "Only published items are used in chat answers.",
    ],
    lockedSource: "circular",
    defaultCategories: "url,website,circular",
  },
  file: {
    faTitle: "افزودن فایل",
    enTitle: "Add file",
    faDesc:
      "فایل بخشنامه یا سند سازمانی را بارگذاری کنید (PDF، Word، Excel، تصویر).",
    enDesc:
      "Upload a circular or organizational file (PDF, Word, Excel, image).",
    faTip:
      "PDF اسکن‌شده با OCR فارسی خوانده می‌شود. مسیر کامل مدیریت دانش همان چهار مرحله است.",
    enTip:
      "Scanned PDFs get Persian OCR. The full knowledge path is the same four steps.",
    faGuide: [
      "فایل را انتخاب کنید یا متن را بچسبانید.",
      "نوع سند روی «بخشنامه/فایل» قفل است.",
      "متن OCR را در مرحله بررسی اصلاح کنید.",
      "تأیید و انتشار را از همان مسیر مدیریت دانش انجام دهید.",
    ],
    enGuide: [
      "Choose a file or paste text.",
      "Document type is locked to circular/file.",
      "Fix OCR text in the Review step.",
      "Approve and publish on the same governance path.",
    ],
    lockedSource: "circular",
    defaultCategories: "circular,file",
  },
  article: {
    faTitle: "افزودن مقاله",
    enTitle: "Add article",
    faDesc: "مقاله، قانون یا ضابطه را به‌عنوان سند دانش اضافه کنید.",
    enDesc: "Add an article, law, or regulation as a knowledge document.",
    faTip:
      "برای قوانین و مقالات تحلیلی از این مسیر استفاده کنید. نوع سند روی «قانون/مقاله» تنظیم شده است.",
    enTip:
      "Use this path for laws and analytical articles. Type is locked to law/article.",
    faGuide: [
      "فایل یا متن مقاله را وارد کنید.",
      "شماره سند و صادرکننده را در صورت وجود بنویسید.",
      "در بررسی، متن را برای استناد دقیق کنید.",
      "پس از انتشار در بازیابی دانش دیده می‌شود.",
    ],
    enGuide: [
      "Upload a file or paste the article text.",
      "Add document number and issuer when available.",
      "Polish the text in Review for citation quality.",
      "After publish it enters knowledge retrieval.",
    ],
    lockedSource: "law",
    defaultCategories: "law,article",
  },
  faq: {
    faTitle: "افزودن پرسش‌های متداول",
    enTitle: "Add FAQ",
    faDesc: "یک جفت پرسش و پاسخ سازمانی را به‌عنوان FAQ ثبت کنید.",
    enDesc: "Register an organizational question/answer pair as FAQ.",
    faTip:
      "عنوان را پرسش کوتاه بگیرید و متن را پاسخ کامل بنویسید؛ یا فایل FAQ بارگذاری کنید.",
    enTip:
      "Use a short question as the title and a full answer as the text — or upload an FAQ file.",
    faGuide: [
      "عنوان = پرسش، متن = پاسخ پیشنهادی.",
      "دسته‌ها را با faq و حوزه موضوعی پر کنید.",
      "پس از بررسی و تأیید، منتشر کنید.",
      "FAQ منتشرشده در تب پرسش‌های متداول دیده می‌شود.",
    ],
    enGuide: [
      "Title = question, text = answer.",
      "Set categories with faq plus topic tags.",
      "Review, approve, then publish.",
      "Published FAQs appear under the FAQ tab.",
    ],
    lockedSource: "faq",
    defaultCategories: "faq",
  },
  database: {
    faTitle: "اتصال پایگاه داده",
    enTitle: "Database connection",
    faDesc:
      "کاتالوگ سازمانی (دیده‌بان، ارمغان) را ببینید و در صورت نیاز اتصال API دانش جدید اضافه کنید.",
    enDesc:
      "Browse the org catalog (Didban, Armaghan) and add another private knowledge API connection when needed.",
    faTip:
      "دکمه «افزودن اتصال» برای منابع جدید است. کاتالوگ سازمانی قفل می‌ماند؛ سوییچ دسترسی بازیابی را کنترل می‌کند.",
    enTip:
      "Use Add connection for new sources. Org catalog rows stay locked; the switch controls retrieval access.",
    faGuide: [
      "فهرست اتصالات را ببینید (IP و نام پایگاه).",
      "با «افزودن اتصال» نشانی API خصوصی و در صورت نیاز IP/نام پایگاه را ثبت کنید.",
      "دیده‌بان و ارمغان کاتالوگ هستند و حذف/ویرایش نمی‌شوند.",
      "از تب دانش → پایگاه‌داده هم همین فهرست در دسترس است.",
    ],
    enGuide: [
      "Browse connections (IP and database name).",
      "Use Add connection for a private API URL plus optional server IP/DB name.",
      "Didban and Armaghan catalog rows cannot be edited or removed.",
      "The Knowledge → Database tab shows the same list.",
    ],
  },
};

function WebsiteAddForm({
  onCreated,
}: {
  onCreated: () => void;
}) {
  const { dir } = useLocale();
  const rtl = dir === "rtl";
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [categories, setCategories] = useState("url,website,circular");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  async function submit() {
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const clean = url.trim();
      if (!/^https?:\/\//i.test(clean)) {
        throw new Error(
          rtl
            ? "آدرس باید با http:// یا https:// شروع شود"
            : "URL must start with http:// or https://",
        );
      }
      const res = await fetch("/api/knowledge/upload", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          source: "circular",
          title: title.trim() || clean,
          text: `منبع وب‌سایت:\n${clean}\n\n(پیش‌نویس — محتوا را در مرحله بررسی تکمیل کنید.)`,
          tags: ["website", "url"],
          categoryIds: categories.split(/[,\s]+/).filter(Boolean),
          issuer: clean,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "create_failed");
      setInfo(
        rtl
          ? "پیش‌نویس وب‌سایت ذخیره شد — ادامه در بررسی/تأیید/انتشار"
          : "Website draft saved — continue in review/approve/publish",
      );
      setUrl("");
      setTitle("");
      onCreated();
    } catch (e) {
      setError(e instanceof Error ? e.message : "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="kn-gov__form">
      {error ? (
        <p className="kn-gov__alert" role="alert">
          {error}
        </p>
      ) : null}
      {info ? <p className="kn-gov__notice">{info}</p> : null}
      <div className="kn-gov__grid">
        <label className="kn-gov__field kn-gov__field--full">
          <span className="kn-gov__label">{rtl ? "آدرس وب‌سایت" : "Website URL"}</span>
          <input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://…"
            inputMode="url"
            autoComplete="url"
          />
        </label>
        <label className="kn-gov__field kn-gov__field--full">
          <span className="kn-gov__label">{rtl ? "عنوان" : "Title"}</span>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={rtl ? "اختیاری — پیش‌فرض همان آدرس" : "Optional — defaults to URL"}
          />
        </label>
        <label className="kn-gov__field kn-gov__field--full">
          <span className="kn-gov__label">{rtl ? "دسته‌ها" : "Categories"}</span>
          <input
            value={categories}
            onChange={(e) => setCategories(e.target.value)}
          />
        </label>
      </div>
      <div className="kn-gov__actions">
        <button
          type="button"
          className="kn-btn kn-btn--primary"
          disabled={busy || !url.trim()}
          onClick={() => void submit()}
        >
          <span className="kn-btn__content">
            {busy
              ? rtl
                ? "در حال ذخیره…"
                : "Saving…"
              : rtl
                ? "ذخیره پیش‌نویس وب‌سایت"
                : "Save website draft"}
          </span>
        </button>
      </div>
    </div>
  );
}

export function SourceAddWorkspace({ kind }: { kind: SourceAddKind }) {
  const { dir, t } = useLocale();
  const rtl = dir === "rtl";
  const router = useRouter();
  const meta = KIND_META[kind];
  const [dbCount, setDbCount] = useState(0);
  const [showFullGov, setShowFullGov] = useState(kind !== "website" && kind !== "database");

  const back = useCallback(() => {
    router.push("/knowledge");
  }, [router]);

  useEffect(() => {
    setShowFullGov(kind !== "website" && kind !== "database");
  }, [kind]);

  const header = useMemo(
    () => (
      <header className="kn-gov__header">
        <div className="kn-gov__header-row">
          <div>
            <h1 className="kn-gov__title">
              {rtl ? meta.faTitle : meta.enTitle}
            </h1>
            <p className="kn-gov__desc">
              {rtl ? meta.faDesc : meta.enDesc}
            </p>
          </div>
          <button
            type="button"
            className="kn-btn kn-btn--secondary kn-btn--sm"
            onClick={back}
          >
            <span className="kn-btn__content">
              {rtl ? "بازگشت به دانش" : "Back to knowledge"}
            </span>
          </button>
        </div>
      </header>
    ),
    [back, meta, rtl],
  );

  if (kind === "database") {
    return (
      <div className="kn-gov kn-gov--page" dir={dir}>
        <div className="kn-gov__inner kn-gov__inner--wide">
          {header}
          <section className="kn-gov__section kn-gov__workspace">
            <aside className="kn-gov__guide kn-gov__guide--rail" aria-live="polite">
              <div className="kn-gov__guide-head">
                <span className="kn-gov__guide-kicker">
                  {rtl ? "راهنمای این منبع" : "Guide for this source"}
                </span>
                <strong className="kn-gov__guide-title">
                  {rtl ? meta.faTitle : meta.enTitle}
                </strong>
              </div>
              <p className="kn-gov__guide-tip">
                {rtl ? meta.faTip : meta.enTip}
              </p>
              <ol className="kn-gov__guide-list">
                {(rtl ? meta.faGuide : meta.enGuide).map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ol>
            </aside>
            <div className="kn-gov__panel kn-gov__panel--step kn-gov__detail">
              <div className="kn-gov__section-head">
                <div>
                  <h2 className="kn-gov__section-title">
                    {rtl ? "کاتالوگ اتصالات" : "Connection catalog"}
                  </h2>
                  <p className="kn-gov__section-desc">
                    {rtl
                      ? `${dbCount.toLocaleString("fa-IR")} اتصال`
                      : `${dbCount} connection(s)`}
                  </p>
                </div>
              </div>
              <DatabaseSources
                dir={dir}
                messages={t.knowledge.databaseSources}
                onConnectionsCount={setDbCount}
              />
            </div>
          </section>
        </div>
      </div>
    );
  }

  if (kind === "website" && !showFullGov) {
    return (
      <div className="kn-gov kn-gov--page" dir={dir}>
        <div className="kn-gov__inner">
          {header}
          <section className="kn-gov__section kn-gov__workspace">
            <aside className="kn-gov__guide kn-gov__guide--rail">
              <div className="kn-gov__guide-head">
                <span className="kn-gov__guide-kicker">
                  {rtl ? "راهنمای این منبع" : "Guide for this source"}
                </span>
                <strong className="kn-gov__guide-title">
                  {rtl ? meta.faTitle : meta.enTitle}
                </strong>
              </div>
              <p className="kn-gov__guide-tip">
                {rtl ? meta.faTip : meta.enTip}
              </p>
              <ol className="kn-gov__guide-list">
                {(rtl ? meta.faGuide : meta.enGuide).map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ol>
              <button
                type="button"
                className="kn-btn kn-btn--secondary kn-btn--sm"
                style={{ marginTop: "1rem" }}
                onClick={() => setShowFullGov(true)}
              >
                <span className="kn-btn__content">
                  {rtl
                    ? "ادامه مسیر کامل مدیریت دانش"
                    : "Open full knowledge path"}
                </span>
              </button>
            </aside>
            <div className="kn-gov__panel kn-gov__panel--step kn-gov__detail">
              <div className="kn-gov__section-head">
                <div>
                  <h2 className="kn-gov__section-title">
                    {rtl ? "۱. ثبت وب‌سایت" : "1. Register website"}
                  </h2>
                  <p className="kn-gov__section-desc">
                    {rtl
                      ? "پس از ذخیره می‌توانید متن را در مسیر بررسی تکمیل کنید."
                      : "After save you can complete the text in the review path."}
                  </p>
                </div>
              </div>
              <WebsiteAddForm onCreated={() => setShowFullGov(true)} />
            </div>
          </section>
        </div>
      </div>
    );
  }

  return (
    <div className="kn-gov--source-focus" data-source-kind={kind}>
      <Governance
        focus={{
          kind,
          titleFa: meta.faTitle,
          titleEn: meta.enTitle,
          descFa: meta.faDesc,
          descEn: meta.enDesc,
          lockedSource: meta.lockedSource,
          defaultCategories: meta.defaultCategories,
          uploadTipFa: meta.faTip,
          uploadTipEn: meta.enTip,
          uploadGuideFa: meta.faGuide,
          uploadGuideEn: meta.enGuide,
        }}
      />
    </div>
  );
}

export function parseSourceAddKind(
  pathname: string | null,
): SourceAddKind | null {
  const parts = (pathname || "").replace(/^\//, "").split("/");
  if (parts[0] !== "governance") return null;
  const kind = parts[1];
  if (
    kind === "website" ||
    kind === "file" ||
    kind === "article" ||
    kind === "faq" ||
    kind === "database"
  ) {
    return kind;
  }
  return null;
}
