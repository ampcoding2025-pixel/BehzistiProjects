"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocale } from "@/lib/i18n/locale";
import { ShareUploadModal } from "@/components/ShareUploadModal";
import type { KnowledgeShareTarget } from "@/lib/types";
import { GovPagination } from "./GovPagination";
import "./governance.css";

type UploadItem = {
  id: string;
  title: string;
  source?: string;
  governance: { status: string };
  shares?: KnowledgeShareTarget[];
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

/** Map upload source folder → knowledge tab id */
function uploadTabType(source?: string): Exclude<SourceFilter, "all" | "database"> {
  if (source === "faq") return "faq";
  if (source === "law") return "article";
  if (source === "url") return "url";
  return "file";
}

type Props = {
  /** When true, render as a section inside another page (no page chrome). */
  embedded?: boolean;
  /** Knowledge tab filter (all / file / article / faq / url). */
  filter?: SourceFilter;
};

export function DocumentAccess({
  embedded = false,
  filter = "all",
}: Props) {
  const { dir } = useLocale();
  const rtl = dir === "rtl";
  const [items, setItems] = useState<UploadItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [shareFor, setShareFor] = useState<UploadItem | null>(null);
  const [page, setPage] = useState(1);

  const load = useCallback(async () => {
    const up = await fetch("/api/knowledge/upload").then((r) => r.json());
    setItems(up.items || []);
  }, []);

  useEffect(() => {
    void load().catch((e) => setError(String(e)));
  }, [load]);

  useEffect(() => {
    setPage(1);
  }, [filter]);

  const published = useMemo(() => {
    const rows = items.filter((i) => i.governance.status === "published");
    if (filter === "all" || filter === "database") return rows;
    return rows.filter((i) => uploadTabType(i.source) === filter);
  }, [items, filter]);

  const totalPages = Math.max(1, Math.ceil(published.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = published.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE,
  );

  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  const panel = (
    <div
      className={
        embedded
          ? "kn-gov__panel kn-gov__panel--step kn-gov__detail kn-gov__acl kn-gov__acl--in-sources"
          : "kn-gov__panel kn-gov__panel--step kn-gov__detail kn-gov__acl"
      }
    >
      <div className="kn-gov__section-head">
        <div>
          <h2 className="kn-gov__section-title">
            {rtl
              ? "دسترسی اسناد (حوزه · سطح · نقش · تیم · کاربر)"
              : "Document access (dept · level · role · team · user)"}
          </h2>
          <p className="kn-gov__section-desc">
            {rtl
              ? "برای هر سند آیکون ⚙ را بزنید تا درخت حوزه را ببینید و سطح، نقش، تیم یا کاربر مجاز را تعیین کنید. RAG فقط برای کسانی که همین مشخصات را دارند این سند را برمی‌گرداند."
              : "Click ⚙ on each document to pick the dept level, role, team, or username. RAG will only surface the doc for matching users."}
          </p>
        </div>
      </div>

      {error ? (
        <p className="kn-gov__desc" style={{ color: "#b91c1c" }}>
          {error}
        </p>
      ) : null}

      <div className="kn-gov__table-wrap kn-gov__table-wrap--paged">
        <table className="kn-gov__table kn-gov__table--access">
          <thead>
            <tr>
              <th scope="col">{rtl ? "عنوان سند" : "Title"}</th>
              <th scope="col">{rtl ? "وضعیت" : "Status"}</th>
              <th scope="col">{rtl ? "حوزه" : "Dept"}</th>
              <th scope="col">{rtl ? "سطح حوزه" : "Dept level"}</th>
              <th scope="col">{rtl ? "نقش" : "Role"}</th>
              <th scope="col">{rtl ? "تیم" : "Team"}</th>
              <th scope="col">{rtl ? "نام کاربری" : "Username"}</th>
              <th scope="col" className="kn-gov__th-actions">
                {rtl ? "تنظیم" : "Set"}
              </th>
            </tr>
          </thead>
          <tbody>
            {!published.length ? (
              <tr>
                <td
                  colSpan={8}
                  style={{
                    textAlign: "center",
                    color: "#94a3b8",
                    padding: "1.5rem",
                  }}
                >
                  {rtl
                    ? "هنوز سندی منتشر نشده. ابتدا از «مدیریت دانش» مراحل بارگذاری تا انتشار را کامل کنید."
                    : "No published documents yet. Complete upload → publish in Knowledge management first."}
                </td>
              </tr>
            ) : (
              pageItems.map((item) => (
                <tr key={item.id}>
                  <td className="kn-gov__table-title">{item.title}</td>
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
                  <td className="kn-gov__td-actions">
                    <div className="kn-gov__actions">
                      <button
                        type="button"
                        className="kn-gov__icon-btn"
                        title={rtl ? "تنظیم دسترسی" : "Set access"}
                        aria-label={rtl ? "تنظیم دسترسی" : "Set access"}
                        onClick={() => setShareFor(item)}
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
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {published.length > 0 ? (
        <GovPagination
          page={safePage}
          totalPages={totalPages}
          rtl={rtl}
          onChange={setPage}
        />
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
              ? "تعیین حوزه، سطح، نقش، تیم و کاربر مجاز برای هر سند منتشرشده"
              : "Set department, level, role, team, and user access for each published document"}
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
