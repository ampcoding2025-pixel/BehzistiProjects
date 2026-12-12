"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ROLE_LABELS_EN,
  ROLE_LABELS_FA,
} from "@/lib/roles";
import type { AgentRole } from "@/lib/types";
import { GovPagination } from "./GovPagination";

const PAGE_SIZE = 8;

export type AclStoreShape = {
  openByDefault: boolean;
  users: Record<string, string[]>;
  apps: Record<string, string[]>;
  /** When true for a user key, category ACL applies; otherwise all sources. */
  aclEnforced?: Record<string, boolean>;
};

export type AclDirectoryUser = {
  key: string;
  displayName: string;
  userName?: string;
  email?: string;
  personalCode?: string;
  lastLoginAt?: string;
  loginCount?: number;
  role?: AgentRole | string;
};

const BASE_CATEGORIES = [
  "faq",
  "circular",
  "law",
  "social",
  "it",
  "paydisk",
] as const;

type Scope = "users" | "apps";

type Props = {
  value: AclStoreShape;
  onChange: (next: AclStoreShape) => void;
  rtl: boolean;
  directoryUsers?: AclDirectoryUser[];
};

function uniqCats(list: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of list) {
    const c = raw.trim();
    if (!c || seen.has(c)) continue;
    seen.add(c);
    out.push(c);
  }
  return out;
}

function catLabel(id: string, rtl: boolean): string {
  const map: Record<string, { fa: string; en: string }> = {
    faq: { fa: "پرسش‌متداول", en: "FAQ" },
    circular: { fa: "بخشنامه", en: "Circular" },
    law: { fa: "قانون", en: "Law" },
    social: { fa: "اجتماعی", en: "Social" },
    it: { fa: "فناوری", en: "IT" },
    paydisk: { fa: "پردیسک", en: "Paydisk" },
    "*": { fa: "همه", en: "All" },
  };
  return map[id] ? (rtl ? map[id].fa : map[id].en) : id;
}

function roleLabel(role: string | undefined, rtl: boolean): string {
  const r = (role || "viewer") as AgentRole;
  const labels = rtl ? ROLE_LABELS_FA : ROLE_LABELS_EN;
  return labels[r] || role || (rtl ? "مشاهده‌گر" : "Viewer");
}

function accessSummary(cats: string[], rtl: boolean): string {
  if (cats.includes("*")) {
    return rtl ? "همه دسته‌ها" : "All categories";
  }
  if (!cats.length) {
    return rtl ? "بدون دسترسی" : "No access";
  }
  return cats.map((c) => catLabel(c, rtl)).join(rtl ? "، " : ", ");
}

export function AclEditor({
  value,
  onChange,
  rtl,
  directoryUsers = [],
}: Props) {
  const [scope, setScope] = useState<Scope>("users");
  const [page, setPage] = useState(1);
  const [newKey, setNewKey] = useState("");
  const [extraCats, setExtraCats] = useState<string[]>([]);
  const [accessModalKey, setAccessModalKey] = useState<string | null>(null);
  const [modalCats, setModalCats] = useState<string[]>([]);
  const [modalDraftCat, setModalDraftCat] = useState("");

  const directoryByKey = useMemo(() => {
    const map = new Map<string, AclDirectoryUser>();
    for (const u of directoryUsers) map.set(u.key, u);
    return map;
  }, [directoryUsers]);

  const userCount = useMemo(() => {
    const keys = new Set<string>([
      ...Object.keys(value.users),
      ...directoryUsers.map((u) => u.key),
    ]);
    return keys.size;
  }, [directoryUsers, value.users]);

  const entries = useMemo(() => {
    if (scope === "apps") {
      return Object.entries(value.apps).sort(([a], [b]) => a.localeCompare(b));
    }
    const keys = new Set<string>([
      ...Object.keys(value.users),
      ...directoryUsers.map((u) => u.key),
    ]);
    return Array.from(keys)
      .sort((a, b) => a.localeCompare(b))
      .map((key) => [key, value.users[key] || []] as [string, string[]]);
  }, [directoryUsers, scope, value.apps, value.users]);

  const totalPages = Math.max(1, Math.ceil(entries.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageEntries = entries.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE,
  );

  useEffect(() => {
    setPage(1);
  }, [scope]);

  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  const knownCategories = useMemo(() => {
    const extras = Object.values(value.users)
      .concat(Object.values(value.apps))
      .flat()
      .filter((c) => c !== "*");
    return uniqCats([...BASE_CATEGORIES, ...extras, ...extraCats]);
  }, [extraCats, value.apps, value.users]);

  function patchScope(nextMap: Record<string, string[]>): void {
    onChange(
      scope === "users"
        ? { ...value, users: nextMap }
        : { ...value, apps: nextMap },
    );
  }

  function setEntryCats(key: string, cats: string[]) {
    const map = { ...(scope === "users" ? value.users : value.apps) };
    map[key] = uniqCats(cats);
    patchScope(map);
  }

  function removeEntry(key: string) {
    const map = { ...(scope === "users" ? value.users : value.apps) };
    delete map[key];
    patchScope(map);
  }

  function addEntry() {
    const key = newKey.trim();
    if (!key) return;
    const map = { ...(scope === "users" ? value.users : value.apps) };
    if (!map[key]) map[key] = [];
    patchScope(map);
    setNewKey("");
    openAccessModal(key, map[key] || []);
  }

  function openAccessModal(key: string, cats?: string[]) {
    const current =
      cats ??
      ((scope === "users" ? value.users : value.apps)[key] || []);
    setModalCats([...current]);
    setModalDraftCat("");
    setAccessModalKey(key);
  }

  function saveAccessModal() {
    if (!accessModalKey) return;
    setEntryCats(accessModalKey, modalCats);
    setAccessModalKey(null);
  }

  function toggleModalAll() {
    setModalCats((prev) => (prev.includes("*") ? [] : ["*"]));
  }

  function toggleModalCat(cat: string) {
    setModalCats((prev) => {
      if (prev.includes("*")) return [cat];
      if (prev.includes(cat)) return prev.filter((c) => c !== cat);
      return [...prev, cat];
    });
  }

  const modalAll = modalCats.includes("*");
  const modalUser = accessModalKey
    ? directoryByKey.get(accessModalKey)
    : undefined;

  return (
    <div className="kn-acl">
      <div className="kn-acl__tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={scope === "users"}
          className={`kn-acl__tab${scope === "users" ? " is-active" : ""}`}
          onClick={() => {
            setScope("users");
          }}
        >
          {rtl
            ? `کاربران (${userCount.toLocaleString("fa-IR")})`
            : `Users (${userCount})`}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={scope === "apps"}
          className={`kn-acl__tab${scope === "apps" ? " is-active" : ""}`}
          onClick={() => setScope("apps")}
        >
          {rtl
            ? `اپلیکیشن‌ها (${Object.keys(value.apps).length.toLocaleString("fa-IR")})`
            : `Apps (${Object.keys(value.apps).length})`}
        </button>
      </div>

      <div className="kn-acl__toolbar">
        <div className="kn-acl__add">
          <input
            value={newKey}
            onChange={(e) => setNewKey(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addEntry();
              }
            }}
            placeholder={
              scope === "users"
                ? rtl
                  ? "نام کاربری / ایمیل SSO"
                  : "SSO username / email"
                : rtl
                  ? "شناسه اپ"
                  : "App id"
            }
          />
          <button
            type="button"
            className="kn-btn kn-btn--secondary kn-btn--sm"
            disabled={!newKey.trim()}
            onClick={addEntry}
          >
            <span className="kn-btn__content">
              {scope === "users"
                ? rtl
                  ? "افزودن کاربر"
                  : "Add user"
                : rtl
                  ? "افزودن اپ"
                  : "Add app"}
            </span>
          </button>
        </div>
      </div>

      <div className="kn-gov__table-wrap kn-gov__table-wrap--paged kn-acl__table-wrap kn-acl__table-wrap--paged">
        <table className="kn-gov__table kn-gov__table--access kn-acl__table">
          <thead>
            <tr>
              <th scope="col">
                {scope === "users"
                  ? rtl
                    ? "نام کاربری"
                    : "Username"
                  : rtl
                    ? "اپ"
                    : "App"}
              </th>
              {scope === "users" ? (
                <th scope="col">{rtl ? "نام" : "Name"}</th>
              ) : null}
              <th scope="col">
                {scope === "users"
                  ? rtl
                    ? "نقش"
                    : "Role"
                  : rtl
                    ? "دسترسی فعلی"
                    : "Current access"}
              </th>
              {scope === "users" ? (
                <th scope="col">{rtl ? "دسترسی دانش" : "Knowledge access"}</th>
              ) : null}
              <th scope="col" className="kn-gov__th-actions">
                {rtl ? "تنظیم" : "Set"}
              </th>
            </tr>
          </thead>
          <tbody>
            {!entries.length ? (
              <tr>
                <td
                  colSpan={scope === "users" ? 5 : 3}
                  style={{
                    textAlign: "center",
                    color: "#94a3b8",
                    padding: "1.5rem",
                  }}
                >
                  {rtl
                    ? "هنوز کاربری نیست. پس از ورود SSO اینجا ظاهر می‌شوند."
                    : "No users yet. They appear after SSO login."}
                </td>
              </tr>
            ) : (
              pageEntries.map(([key, cats]) => {
                const dirUser = directoryByKey.get(key);
                const username =
                  scope === "users"
                    ? dirUser?.userName || dirUser?.personalCode || key
                    : key;
                return (
                  <tr key={key}>
                    <td className="kn-gov__table-title">{username}</td>
                    {scope === "users" ? (
                      <td className="kn-gov__acl-cell">
                        {dirUser?.displayName && dirUser.displayName !== username
                          ? dirUser.displayName
                          : "—"}
                      </td>
                    ) : null}
                    <td className="kn-gov__acl-cell">
                      {scope === "users" ? (
                        <span className="kn-acl__role">
                          {roleLabel(dirUser?.role, rtl)}
                        </span>
                      ) : (
                        accessSummary(cats, rtl)
                      )}
                    </td>
                    {scope === "users" ? (
                      <td className="kn-gov__acl-cell">
                        {accessSummary(cats, rtl)}
                      </td>
                    ) : null}
                    <td className="kn-gov__td-actions">
                      <div className="kn-gov__actions kn-acl__actions">
                        <button
                          type="button"
                          className="kn-gov__icon-btn"
                          title={
                            rtl
                              ? "اعطای دسترسی دانش"
                              : "Grant knowledge access"
                          }
                          aria-label={
                            rtl ? "تنظیمات دسترسی" : "Access settings"
                          }
                          onClick={() => openAccessModal(key)}
                        >
                          <svg
                            viewBox="0 0 24 24"
                            width="18"
                            height="18"
                            aria-hidden="true"
                          >
                            <path
                              fill="currentColor"
                              d="M19.14 12.94c.04-.31.06-.63.06-.94s-.02-.63-.06-.94l2.03-1.58a.5.5 0 0 0 .12-.64l-1.92-3.32a.5.5 0 0 0-.6-.22l-2.39.96a7.1 7.1 0 0 0-1.63-.94l-.36-2.54A.5.5 0 0 0 13.9 2h-3.8a.5.5 0 0 0-.49.42l-.36 2.54c-.59.24-1.13.55-1.63.94l-2.39-.96a.5.5 0 0 0-.6.22L2.71 8.48a.5.5 0 0 0 .12.64l2.03 1.58c-.04.31-.06.63-.06.94s.02.63.06.94L2.83 14.58a.5.5 0 0 0-.12.64l1.92 3.32c.14.24.43.34.68.22l2.39-.96c.5.39 1.04.71 1.63.94l.36 2.54c.05.24.25.42.49.42h3.8c.24 0 .44-.18.49-.42l.36-2.54c.59-.24 1.13-.55 1.63-.94l2.39.96c.25.12.54.02.68-.22l1.92-3.32a.5.5 0 0 0-.12-.64l-2.03-1.58zM12 15.5A3.5 3.5 0 1 1 12 8a3.5 3.5 0 0 1 0 7.5z"
                            />
                          </svg>
                        </button>
                        <button
                          type="button"
                          className="kn-gov__icon-btn kn-acl__remove--trash"
                          title={rtl ? "حذف" : "Remove"}
                          aria-label={rtl ? "حذف" : "Remove"}
                          onClick={() => removeEntry(key)}
                        >
                          <svg
                            viewBox="0 0 24 24"
                            width="18"
                            height="18"
                            aria-hidden="true"
                          >
                            <path
                              fill="currentColor"
                              d="M6 7h12v2H6V7zm2 3h8l-1 10H9L8 10zm3-6h2l1 2h-4l1-2z"
                            />
                          </svg>
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {entries.length > 0 ? (
        <GovPagination
          page={safePage}
          totalPages={totalPages}
          rtl={rtl}
          onChange={setPage}
        />
      ) : null}

      {accessModalKey ? (
        <div
          className="kn-acl__modal-backdrop"
          role="presentation"
          onClick={() => setAccessModalKey(null)}
        >
          <div
            className="kn-acl__modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="kn-acl-access-title"
            onClick={(e) => e.stopPropagation()}
          >
            <header className="kn-acl__modal-head">
              <div>
                <h3 id="kn-acl-access-title">
                  {rtl ? "اعطای دسترسی دانش" : "Grant knowledge access"}
                </h3>
                <p className="kn-acl__modal-sub">
                  {modalUser?.displayName
                    ? `${modalUser.displayName} · ${accessModalKey}`
                    : accessModalKey}
                  {modalUser?.role
                    ? ` · ${roleLabel(modalUser.role, rtl)}`
                    : ""}
                </p>
              </div>
              <button
                type="button"
                className="kn-acl__close"
                aria-label={rtl ? "بستن" : "Close"}
                onClick={() => setAccessModalKey(null)}
              >
                ×
              </button>
            </header>
            <div className="kn-acl__modal-body">
              <p className="kn-acl__modal-lead">
                {rtl
                  ? "دسته‌هایی که این کاربر می‌تواند در پاسخ‌ها ببیند را انتخاب کنید:"
                  : "Choose which knowledge categories this user can retrieve:"}
              </p>
              <button
                type="button"
                className={`kn-acl__chip kn-acl__chip--all${modalAll ? " is-on" : ""}`}
                onClick={toggleModalAll}
              >
                {rtl ? "همه" : "All"}
              </button>
              <div className="kn-acl__chips" role="group">
                {knownCategories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    className={`kn-acl__chip${
                      !modalAll && modalCats.includes(cat) ? " is-on" : ""
                    }${modalAll ? " is-disabled" : ""}`}
                    disabled={modalAll}
                    onClick={() => toggleModalCat(cat)}
                  >
                    {catLabel(cat, rtl)}
                  </button>
                ))}
              </div>
              {!modalAll ? (
                <div className="kn-acl__custom">
                  <input
                    value={modalDraftCat}
                    onChange={(e) => setModalDraftCat(e.target.value)}
                    placeholder={
                      rtl ? "دسته سفارشی…" : "Custom category…"
                    }
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        const c = modalDraftCat.trim();
                        if (!c) return;
                        setExtraCats((prev) => uniqCats([...prev, c]));
                        toggleModalCat(c);
                        setModalDraftCat("");
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="kn-btn kn-btn--secondary kn-btn--sm"
                    disabled={!modalDraftCat.trim()}
                    onClick={() => {
                      const c = modalDraftCat.trim();
                      if (!c) return;
                      setExtraCats((prev) => uniqCats([...prev, c]));
                      toggleModalCat(c);
                      setModalDraftCat("");
                    }}
                  >
                    <span className="kn-btn__content">
                      {rtl ? "افزودن" : "Add"}
                    </span>
                  </button>
                </div>
              ) : null}
              <p className="kn-acl__modal-lead">
                {modalAll
                  ? rtl
                    ? "دسترسی کامل به همه دسته‌ها"
                    : "Full access to all categories"
                  : modalCats.length
                    ? accessSummary(modalCats, rtl)
                    : rtl
                      ? "بدون دسته = بدون دسترسی به دانش"
                      : "No categories = no knowledge access"}
              </p>
            </div>
            <footer className="kn-acl__modal-foot">
              <button
                type="button"
                className="kn-btn kn-btn--secondary kn-btn--sm"
                onClick={() => setAccessModalKey(null)}
              >
                <span className="kn-btn__content">
                  {rtl ? "انصراف" : "Cancel"}
                </span>
              </button>
              <button
                type="button"
                className="kn-btn kn-btn--primary kn-btn--sm"
                onClick={saveAccessModal}
              >
                <span className="kn-btn__content">
                  {rtl ? "اعمال دسترسی" : "Apply access"}
                </span>
              </button>
            </footer>
          </div>
        </div>
      ) : null}
    </div>
  );
}
