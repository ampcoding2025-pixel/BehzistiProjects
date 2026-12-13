"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale } from "@/lib/i18n/locale";
import { ShareUploadModal } from "@/components/ShareUploadModal";
import type { KnowledgeShareTarget } from "@/lib/types";
import { GovPagination } from "./GovPagination";
import "./governance.css";

type ShareColumns = {
  departments: string[];
  orgLevels: string[];
  roles: string[];
  teams: string[];
  users: string[];
};

type UploadItem = {
  id: string;
  title: string;
  source?: string;
  ownerId?: string;
  createdBy?: string;
  governance: { status: string };
  shares?: KnowledgeShareTarget[];
  shareColumns?: ShareColumns;
  extractionStatus?: string;
  brokenPersianNative?: boolean;
  ocrJobStatus?: "idle" | "queued" | "processing" | "done" | "failed";
  ocrMismatchPercent?: number;
  ocrPagesDone?: number;
  ocrPagesTotal?: number;
  originalFileName?: string;
};

type SourceFilter = "all" | "url" | "file" | "article" | "faq" | "database";

const PAGE_SIZE = 8;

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
  item: Pick<
    UploadItem,
    | "ocrJobStatus"
    | "extractionStatus"
    | "brokenPersianNative"
    | "ocrPagesDone"
    | "ocrPagesTotal"
  >,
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
  if (
    item.extractionStatus === "ocr_ok" ||
    (s === "done" && item.extractionStatus !== "ok")
  ) {
    return rtl ? "OCR انجام شد" : "OCR done";
  }
  if (
    s === "failed" ||
    item.extractionStatus === "needs_ocr" ||
    (item.brokenPersianNative && s !== "done")
  ) {
    return rtl ? "نیاز به OCR / ناموفق" : "OCR needed / failed";
  }
  if (item.extractionStatus === "ok" || (s === "done" && item.extractionStatus === "ok")) {
    return rtl ? "متن لایه PDF (بدون OCR)" : "PDF text layer (no OCR)";
  }
  return "—";
}

function joinLabels(values: string[] | undefined) {
  const labels = (values || []).map((v) => v.trim()).filter(Boolean);
  if (!labels.length) return "—";
  return labels.join("، ");
}

function columnLabels(item: UploadItem, key: keyof ShareColumns) {
  if (item.shareColumns) return joinLabels(item.shareColumns[key]);
  const typeMap: Record<keyof ShareColumns, KnowledgeShareTarget["type"]> = {
    departments: "department",
    orgLevels: "org_node",
    roles: "role",
    teams: "team",
    users: "user",
  };
  const labels = (item.shares || [])
    .filter((s) => s.type === typeMap[key])
    .map((s) => s.label || s.id)
    .filter(Boolean);
  return joinLabels(labels);
}

/** Map upload source folder → knowledge tab id */
function uploadTabType(source?: string): Exclude<SourceFilter, "all" | "database"> {
  if (source === "faq") return "faq";
  if (source === "law") return "article";
  if (source === "url") return "url";
  return "file";
}

function normKey(value: string | undefined | null) {
  return String(value || "")
    .trim()
    .toLowerCase();
}

function isOwnedByMe(item: UploadItem, viewerKeys: string[]) {
  if (!viewerKeys.length) return false;
  const keys = viewerKeys.map(normKey).filter(Boolean);
  const owners = [item.ownerId, item.createdBy].map(normKey).filter(Boolean);
  return owners.some((owner) => keys.includes(owner));
}

/**
 * Not owned by me, but already in the API visibility list.
 * Trust `/api/knowledge/upload` filtering — do not drop rows for admins
 * just because `shares` is empty (that hid catalog/seed docs on /knowledge
 * while /governance still showed them).
 */
function isAccessibleOther(item: UploadItem, viewerKeys: string[]) {
  return !isOwnedByMe(item, viewerKeys);
}

function tabTypeOf(source?: string): Exclude<SourceFilter, "all" | "database"> {
  return uploadTabType(source);
}

/** Map upload source → governance detail route */
function detailPathForUpload(item: UploadItem): string | null {
  if (!item.id || item.id.startsWith("didban-") || item.ownerId === "system:faq") {
    return null;
  }
  const tab = uploadTabType(item.source);
  if (tab === "faq") return `/governance/faq?id=${encodeURIComponent(item.id)}`;
  if (tab === "article") return `/governance/article?id=${encodeURIComponent(item.id)}`;
  if (tab === "url") return `/governance/website?id=${encodeURIComponent(item.id)}`;
  return `/governance/file?id=${encodeURIComponent(item.id)}`;
}

type DocCounts = {
  all: number;
  url: number;
  file: number;
  article: number;
  faq: number;
};

type Props = {
  /** When true, render as a section inside another page (no page chrome). */
  embedded?: boolean;
  /** Knowledge tab filter (all / file / article / faq / url). */
  filter?: SourceFilter;
  /** Bump to reload rows after an in-page upload. */
  reloadKey?: number;
  /** Report visible document counts for tab badges. */
  onCounts?: (counts: DocCounts) => void;
};

function DocsTable({
  rows,
  emptyText,
  rtl,
  page,
  onPageChange,
  onShare,
  onOpenDetail,
  showShare = true,
}: {
  rows: UploadItem[];
  emptyText: string;
  rtl: boolean;
  page: number;
  onPageChange: (p: number) => void;
  onShare: (item: UploadItem) => void;
  onOpenDetail?: (item: UploadItem) => void;
  showShare?: boolean;
}) {
  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = rows.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE,
  );

  return (
    <>
      <div className="kn-gov__table-wrap kn-gov__table-wrap--paged">
        <table className="kn-gov__table kn-gov__table--access">
          <thead>
            <tr>
              <th scope="col">{rtl ? "عنوان سند" : "Title"}</th>
              <th scope="col">{rtl ? "وضعیت OCR" : "OCR status"}</th>
              <th scope="col">{rtl ? "وضعیت" : "Status"}</th>
              <th scope="col">{rtl ? "حوزه" : "Dept"}</th>
              <th scope="col">{rtl ? "سطح حوزه" : "Dept level"}</th>
              <th scope="col">{rtl ? "نقش" : "Role"}</th>
              <th scope="col">{rtl ? "تیم" : "Team"}</th>
              <th scope="col">{rtl ? "نام کاربری" : "Username"}</th>
              {showShare ? (
                <th scope="col" className="kn-gov__th-actions">
                  {rtl ? "اشتراک" : "Share"}
                </th>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {!rows.length ? (
              <tr>
                <td
                  colSpan={showShare ? 9 : 8}
                  style={{
                    textAlign: "center",
                    color: "#94a3b8",
                    padding: "1.5rem",
                  }}
                >
                  {emptyText}
                </td>
              </tr>
            ) : (
              pageItems.map((item) => (
                <tr
                  key={item.id}
                  className={onOpenDetail ? "kn-gov__row--clickable" : undefined}
                  onClick={() => onOpenDetail?.(item)}
                  onKeyDown={(e) => {
                    if (!onOpenDetail) return;
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onOpenDetail(item);
                    }
                  }}
                  tabIndex={onOpenDetail ? 0 : undefined}
                  role={onOpenDetail ? "button" : undefined}
                  aria-label={
                    onOpenDetail
                      ? rtl
                        ? `جزئیات ${item.title}`
                        : `Open ${item.title}`
                      : undefined
                  }
                >
                  <td className="kn-gov__table-title">{item.title}</td>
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
                    {columnLabels(item, "departments")}
                  </td>
                  <td className="kn-gov__acl-cell">
                    {columnLabels(item, "orgLevels")}
                  </td>
                  <td className="kn-gov__acl-cell">
                    {columnLabels(item, "roles")}
                  </td>
                  <td className="kn-gov__acl-cell">
                    {columnLabels(item, "teams")}
                  </td>
                  <td className="kn-gov__acl-cell">
                    {columnLabels(item, "users")}
                  </td>
                  {showShare ? (
                    <td className="kn-gov__td-actions">
                      <div className="kn-gov__actions">
                        <button
                          type="button"
                          className="kn-gov__icon-btn"
                          title={rtl ? "اشتراک‌گذاری" : "Share"}
                          aria-label={rtl ? "اشتراک‌گذاری" : "Share"}
                          onClick={(e) => {
                            e.stopPropagation();
                            onShare(item);
                          }}
                        >
                          <svg
                            viewBox="0 0 24 24"
                            width="18"
                            height="18"
                            fill="none"
                            aria-hidden="true"
                          >
                            <path
                              d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 1 1 0-2.684m0 2.684 6.632 3.316m-6.632-6 6.632-3.316m0 0a3 3 0 1 0 5.367-2.684 3 3 0 0 0-5.367 2.684zm0 9.316a3 3 0 1 0 5.368 2.684 3 3 0 0 0-5.368-2.684z"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </svg>
                        </button>
                      </div>
                    </td>
                  ) : null}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {rows.length > 0 ? (
        <GovPagination
          page={safePage}
          totalPages={totalPages}
          rtl={rtl}
          onChange={onPageChange}
        />
      ) : null}
    </>
  );
}

export function DocumentAccess({
  embedded = false,
  filter = "all",
  reloadKey = 0,
  onCounts,
}: Props) {
  const { dir, locale } = useLocale();
  const rtl = dir === "rtl";
  const router = useRouter();
  const [items, setItems] = useState<UploadItem[]>([]);
  const [curatedFaq, setCuratedFaq] = useState<UploadItem[]>([]);
  const [viewerKeys, setViewerKeys] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [shareFor, setShareFor] = useState<UploadItem | null>(null);

  const openDetail = useCallback(
    (item: UploadItem) => {
      const path = detailPathForUpload(item);
      if (!path) return;
      router.push(path);
    },
    [router],
  );
  const [minePage, setMinePage] = useState(1);
  const [sharedPage, setSharedPage] = useState(1);
  const [curatedPage, setCuratedPage] = useState(1);

  const load = useCallback(async () => {
    const [upRes, faqRes] = await Promise.all([
      fetch("/api/knowledge/upload"),
      fetch(
        `/api/knowledge?source=faq&pageSize=100&locale=${encodeURIComponent(locale || "fa")}`,
        { cache: "no-store", credentials: "include" },
      ),
    ]);
    const up = (await upRes.json()) as {
      items?: UploadItem[];
      viewerKey?: string;
      viewerKeys?: string[];
    };
    setItems(up.items || []);
    const keys = [
      ...(Array.isArray(up.viewerKeys) ? up.viewerKeys : []),
      up.viewerKey || "",
    ].filter(Boolean);
    setViewerKeys(Array.from(new Set(keys)));

    if (faqRes.ok) {
      const faqData = (await faqRes.json()) as {
        docs?: Array<{
          id: string;
          title: string;
          source?: string;
          categoryIds?: string[];
          meta?: { category?: string; corpus?: string };
        }>;
      };
      setCuratedFaq(
        (faqData.docs || []).map((d) => ({
          id: d.id,
          title: d.title,
          source: "faq",
          ownerId: "system:faq",
          createdBy: "system:faq",
          governance: { status: "published" },
          shares: [],
          shareColumns: {
            departments: [],
            orgLevels: [],
            roles: [],
            teams: [],
            users: [
              d.meta?.corpus === "armaghan"
                ? "ارمغان"
                : d.meta?.corpus === "didban"
                  ? "دیده‌بان"
                  : d.meta?.corpus === "icf"
                    ? "ICF"
                    : d.meta?.category || "FAQ",
            ],
          },
        })),
      );
    } else {
      setCuratedFaq([]);
    }
  }, [locale]);

  useEffect(() => {
    void load().catch((e) => setError(String(e)));
  }, [load, reloadKey]);

  // Poll while any upload has OCR queued/processing so /knowledge stays live.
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

  useEffect(() => {
    setMinePage(1);
    setSharedPage(1);
    setCuratedPage(1);
  }, [filter]);

  const showCurated = filter === "all" || filter === "faq";

  const curatedVisible = useMemo(
    () => (showCurated ? curatedFaq : []),
    [curatedFaq, showCurated],
  );

  const visible = useMemo(() => {
    const mineAll = items.filter((i) => isOwnedByMe(i, viewerKeys));
    const sharedAll = items.filter((i) => isAccessibleOther(i, viewerKeys));
    const uploadVisible = [
      ...mineAll,
      ...sharedAll.filter((s) => !mineAll.some((m) => m.id === s.id)),
    ];
    return [...uploadVisible, ...curatedFaq];
  }, [items, viewerKeys, curatedFaq]);

  useEffect(() => {
    if (!onCounts) return;
    const counts: DocCounts = {
      all: visible.length,
      url: visible.filter((i) => tabTypeOf(i.source) === "url").length,
      file: visible.filter((i) => tabTypeOf(i.source) === "file").length,
      article: visible.filter((i) => tabTypeOf(i.source) === "article").length,
      faq: visible.filter((i) => tabTypeOf(i.source) === "faq").length,
    };
    onCounts(counts);
  }, [visible, onCounts]);

  const byTab = useMemo(() => {
    if (filter === "all" || filter === "database") return items;
    return items.filter((i) => uploadTabType(i.source) === filter);
  }, [items, filter]);

  const mine = useMemo(
    () => byTab.filter((i) => isOwnedByMe(i, viewerKeys)),
    [byTab, viewerKeys],
  );

  const shared = useMemo(
    () => byTab.filter((i) => isAccessibleOther(i, viewerKeys)),
    [byTab, viewerKeys],
  );

  const panel = (
    <div
      className={
        embedded
          ? "kn-gov__panel kn-gov__panel--step kn-gov__detail kn-gov__acl kn-gov__acl--in-sources"
          : "kn-gov__panel kn-gov__panel--step kn-gov__detail kn-gov__acl"
      }
    >
      {error ? (
        <p className="kn-gov__desc" style={{ color: "#b91c1c" }}>
          {error}
        </p>
      ) : null}

      <section className="kn-docs-block">
        <div className="kn-gov__section-head">
          <div>
            <h2 className="kn-gov__section-title">
              {rtl ? "اسناد من" : "My documents"}
              <span className="kn-docs-block__count">
                {" "}
                (
                {rtl
                  ? mine.length.toLocaleString("fa-IR")
                  : String(mine.length)}
                )
              </span>
            </h2>
            <p className="kn-gov__section-desc">
              {rtl
                ? "فایل‌هایی که از «منبع جدید» بارگذاری کرده‌اید. با دکمه «اشتراک» افراد عضو و نقش‌شان را جستجو کنید."
                : "Files you added via New source. Use Share to search joined people and their roles."}
            </p>
          </div>
        </div>
        <DocsTable
          rows={mine}
          emptyText={
            rtl
              ? "هنوز سندی بارگذاری نکرده‌اید. از دکمه «منبع جدید» فایل اضافه کنید."
              : "No documents yet. Use New source to upload a file."
          }
          rtl={rtl}
          page={minePage}
          onPageChange={setMinePage}
          onShare={setShareFor}
          onOpenDetail={openDetail}
          showShare
        />
      </section>

      <section className="kn-docs-block kn-docs-block--shared">
        <div className="kn-gov__section-head">
          <div>
            <h2 className="kn-gov__section-title">
              {rtl ? "اسناد مشترک با من" : "Shared with me"}
              <span className="kn-docs-block__count">
                {" "}
                (
                {rtl
                  ? shared.length.toLocaleString("fa-IR")
                  : String(shared.length)}
                )
              </span>
            </h2>
            <p className="kn-gov__section-desc">
              {rtl
                ? "اسناد دیگران که برای شما قابل مشاهده‌اند (اشتراک، کاتالوگ، یا دسترسی سازمانی)."
                : "Other documents visible to you (shares, catalog, or org access)."}
            </p>
          </div>
        </div>
        <DocsTable
          rows={shared}
          emptyText={
            rtl
              ? "هنوز سند مشترکی برای شما نیست."
              : "No documents have been shared with you yet."
          }
          rtl={rtl}
          page={sharedPage}
          onPageChange={setSharedPage}
          onShare={setShareFor}
          onOpenDetail={openDetail}
          showShare
        />
      </section>

      {showCurated ? (
        <section className="kn-docs-block kn-docs-block--curated">
          <div className="kn-gov__section-head">
            <div>
              <h2 className="kn-gov__section-title">
                {rtl ? "پرسش‌های متداول سیستمی" : "System FAQ corpus"}
                <span className="kn-docs-block__count">
                  {" "}
                  (
                  {rtl
                    ? curatedVisible.length.toLocaleString("fa-IR")
                    : String(curatedVisible.length)}
                  )
                </span>
              </h2>
              <p className="kn-gov__section-desc">
                {rtl
                  ? "از پوشه FAQ پروژه بارگذاری می‌شود (دیده‌بان، ICF، ارمغان، …). با خاموش بودن ACL در چت قابل بازیابی است؛ اینجا فقط برای مشاهده فهرست است."
                  : "Loaded from the project FAQ folder (Didban, ICF, Armaghan, …). With ACL off these are retrievable in chat; listed here for browsing."}
              </p>
            </div>
          </div>
          <DocsTable
            rows={curatedVisible}
            emptyText={
              rtl
                ? "هیچ FAQ سیستمی یافت نشد. فایل‌های JSON را در پوشه FAQ قرار دهید."
                : "No system FAQ found. Add JSON packs under the FAQ folder."
            }
            rtl={rtl}
            page={curatedPage}
            onPageChange={setCuratedPage}
            onShare={setShareFor}
            showShare={false}
          />
        </section>
      ) : null}
    </div>
  );

  const modal = (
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
        setShareFor((prev) => (prev ? { ...prev, shares } : prev));
      }}
    />
  );

  if (embedded) {
    return (
      <div className="kn-gov kn-gov--embedded" dir={dir}>
        {panel}
        {modal}
      </div>
    );
  }

  return (
    <div className="kn-gov kn-gov--page" dir={dir}>
      <div className="kn-gov__inner kn-gov__inner--wide">
        <header className="kn-gov__header">
          <h1 className="kn-gov__title">
            {rtl ? "دسترسی اسناد" : "Document access"}
          </h1>
          <p className="kn-gov__desc">
            {rtl
              ? "اسناد خودتان و اسناد مشترکی که بر اساس حوزه، سطح، نقش و تیم با شما به‌اشتراک گذاشته شده‌اند"
              : "Your documents and docs shared with you by department, level, role, and team"}
          </p>
        </header>

        <section className="kn-gov__section kn-gov__workspace kn-gov__workspace--single">
          {panel}
        </section>

        {modal}
      </div>
    </div>
  );
}
