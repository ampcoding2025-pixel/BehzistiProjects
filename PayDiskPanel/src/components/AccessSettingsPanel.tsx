"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { LoadingBlock, LoadingSpinner } from "@/components/LoadingSpinner";
import type { DiskFamily } from "@/lib/types";

type DbUserHit = {
  id: number;
  username: string;
  displayName?: string;
  department?: string;
  role: string;
  /** PayDiskPanel admin (PanelUser.role) — locks type/flag edits */
  isAdmin: boolean;
  /** HQ dbo.User.IsAdministrator — display only; does not lock panel ACL */
  hqAdmin?: boolean;
  centerId: number;
};

function userLabel(u: { username: string; displayName?: string }) {
  const name = (u.displayName || "").trim();
  if (name && name.toLowerCase() !== u.username.toLowerCase()) return name;
  return u.username;
}

type AccessTypeRef = {
  family: DiskFamily;
  typeId: string;
  label: string;
  /** Full title shown on hover when label is truncated. */
  description?: string;
};

type AccessRow = {
  username: string;
  dbUserId?: number | null;
  displayName?: string;
  /** Optional — واحد سازمانی (مثلاً مالی) */
  department?: string;
  typeRefs: AccessTypeRef[];
  canCreate: boolean;
  canApprove: boolean;
  canDownloadDiskette: boolean;
  canDownloadDraft: boolean;
  canObserve: boolean;
};

function sameUser(a: string, b: string) {
  return a.toLowerCase() === b.toLowerCase();
}

function blankRow(hit: DbUserHit): AccessRow {
  return {
    username: hit.username,
    dbUserId: hit.id || null,
    displayName: userLabel(hit),
    department: (hit.department || "").trim(),
    typeRefs: [],
    canCreate: true,
    canApprove: true,
    canDownloadDiskette: true,
    canDownloadDraft: false,
    canObserve: false,
  };
}

export function AccessSettingsPanel() {
  const searchParams = useSearchParams();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [canManageAdmins, setCanManageAdmins] = useState(false);
  const [adminBusy, setAdminBusy] = useState(false);
  const [rows, setRows] = useState<AccessRow[]>([]);
  const [preselectDone, setPreselectDone] = useState(false);

  const [userQ, setUserQ] = useState("");
  const [userHits, setUserHits] = useState<DbUserHit[]>([]);
  const [userSearching, setUserSearching] = useState(false);
  const [selectedUser, setSelectedUser] = useState<DbUserHit | null>(null);
  /** PanelUser.role === admin keyed by lowercased username */
  const [panelAdminByUser, setPanelAdminByUser] = useState<
    Record<string, boolean>
  >({});

  const [family, setFamily] = useState<DiskFamily>("yarane");
  const [typeQ, setTypeQ] = useState("");
  const [typeOptions, setTypeOptions] = useState<AccessTypeRef[]>([]);
  const [typeLoading, setTypeLoading] = useState(false);

  const loadAccess = useCallback(async () => {
    setLoading(true);
    setError(null);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 12000);
    try {
      const res = await fetch("/api/settings/access?family=yarane", {
        signal: ctrl.signal,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setError(data.message || "بارگذاری دسترسی‌ها ناموفق");
        return;
      }
      setCanEdit(!!data.canEdit);
      setCanManageAdmins(!!data.canManageAdmins);
      setRows(
        (data.users || []).map((u: AccessRow) => ({
          ...u,
          typeRefs: Array.isArray(u.typeRefs) ? u.typeRefs : [],
          canCreate: !!u.canCreate,
          canApprove: !!u.canApprove,
          canDownloadDiskette: u.canDownloadDiskette !== false,
          canDownloadDraft: !!u.canDownloadDraft,
          canObserve: !!u.canObserve,
        })),
      );
      setTypeOptions(data.typeOptions || []);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setError(
          "بارگذاری دسترسی طول کشید — دیتابیس پنل (App DB) در دسترس نیست. دوباره تلاش کنید.",
        );
      } else {
        setError("خطای شبکه");
      }
    } finally {
      clearTimeout(timer);
      setLoading(false);
    }
  }, []);

  const loadPanelAdmins = useCallback(async () => {
    try {
      const res = await fetch("/api/settings/users/allowlist");
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) return;
      const map: Record<string, boolean> = {};
      for (const u of data.users || []) {
        const name = String(u.username || "").toLowerCase();
        if (!name) continue;
        map[name] = String(u.role || "").toLowerCase() === "admin";
      }
      setPanelAdminByUser(map);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    void loadAccess();
    void loadPanelAdmins();
  }, [loadAccess, loadPanelAdmins]);

  useEffect(() => {
    const t = setTimeout(async () => {
      const q = userQ.trim();
      if (q.length < 1) {
        setUserHits([]);
        return;
      }
      // Don't re-search while a user is already selected with the same query
      if (selectedUser && sameUser(selectedUser.username, q)) {
        setUserHits([]);
        return;
      }
      setUserSearching(true);
      try {
        const res = await fetch(`/api/settings/users?q=${encodeURIComponent(q)}`);
        const data = await res.json();
        if (res.ok && data.ok) {
          setUserHits(
            (data.users || []).map((u: DbUserHit) => ({
              ...u,
              hqAdmin: !!u.isAdmin,
              isAdmin: !!panelAdminByUser[String(u.username || "").toLowerCase()],
            })),
          );
        } else setUserHits([]);
      } catch {
        setUserHits([]);
      } finally {
        setUserSearching(false);
      }
    }, 280);
    return () => clearTimeout(t);
  }, [userQ, selectedUser, panelAdminByUser]);

  useEffect(() => {
    const t = setTimeout(async () => {
      setTypeLoading(true);
      try {
        const params = new URLSearchParams({
          family,
          typeQ: typeQ.trim(),
        });
        const res = await fetch(`/api/settings/access?${params}`);
        const data = await res.json();
        if (res.ok && data.ok) setTypeOptions(data.typeOptions || []);
      } catch {
        /* keep previous */
      } finally {
        setTypeLoading(false);
      }
    }, 200);
    return () => clearTimeout(t);
  }, [family, typeQ]);

  const current = useMemo(() => {
    if (!selectedUser) return null;
    return (
      rows.find((r) => sameUser(r.username, selectedUser.username)) || null
    );
  }, [rows, selectedUser]);

  /** Upsert row for selected DB user in one atomic setState. */
  function upsertSelected(
    hit: DbUserHit,
    mutate: (row: AccessRow) => AccessRow,
  ) {
    setRows((prev) => {
      const i = prev.findIndex((r) => sameUser(r.username, hit.username));
      if (i < 0) {
        return [...prev, mutate(blankRow(hit))];
      }
      const next = [...prev];
      const base = {
        ...next[i]!,
        displayName: next[i]!.displayName || userLabel(hit),
      };
      next[i] = mutate(base);
      return next;
    });
  }

  function applyFamilyFromRefs(refs: AccessTypeRef[]) {
    const hasMostamari = refs.some((t) => t.family === "mostamari");
    const hasYarane = refs.some((t) => t.family === "yarane");
    if (hasMostamari && !hasYarane) setFamily("mostamari");
    else if (hasYarane && !hasMostamari) setFamily("yarane");
  }

  function selectDbUser(hit: DbUserHit) {
    const key = hit.username.toLowerCase();
    // Prefer explicit role from caller (enrichment / admin toggle); else PanelUser map.
    const panelAdmin =
      hit.role === "admin"
        ? true
        : hit.role === "operator"
          ? false
          : !!panelAdminByUser[key];
    const nextHit: DbUserHit = {
      ...hit,
      isAdmin: panelAdmin,
      hqAdmin: !!hit.hqAdmin,
      role: panelAdmin ? "admin" : "operator",
    };
    setSelectedUser(nextHit);
    setUserQ(hit.username);
    setUserHits([]);
    setMsg(null);
    setError(null);
    // Ensure a mutable ACL row exists (defaults: create+approve on)
    setRows((prev) => {
      const i = prev.findIndex((r) => sameUser(r.username, hit.username));
      if (i < 0) return [...prev, blankRow(nextHit)];
      const name = userLabel(nextHit);
      const hqDept = (hit.department || "").trim();
      const next = [...prev];
      const existing = next[i]!;
      next[i] = {
        ...existing,
        displayName: name || existing.displayName,
        dbUserId: hit.id || existing.dbUserId,
        // Prefer existing panel dept; else HQ hint when present.
        department: (existing.department || hqDept || "").trim(),
      };
      applyFamilyFromRefs(existing.typeRefs || []);
      return next;
    });
    // Always re-load this user's saved grants from App DB (blankRow / race-safe).
    void hydrateUserAccess(hit.username, nextHit);
  }

  async function hydrateUserAccess(username: string, hit: DbUserHit) {
    try {
      const res = await fetch(
        `/api/settings/access?username=${encodeURIComponent(username)}`,
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok || !data.user) return;
      const u = data.user as AccessRow & {
        isPanelAdmin?: boolean;
        panelRole?: string;
      };
      const typeRefs = Array.isArray(u.typeRefs) ? u.typeRefs : [];
      const isPanelAdmin =
        !!u.isPanelAdmin || String(u.panelRole || "").toLowerCase() === "admin";
      setPanelAdminByUser((prev) => ({
        ...prev,
        [username.toLowerCase()]: isPanelAdmin,
      }));
      setSelectedUser((prev) =>
        prev && sameUser(prev.username, username)
          ? {
              ...prev,
              ...hit,
              isAdmin: isPanelAdmin,
              role: isPanelAdmin ? "admin" : "operator",
              displayName: u.displayName || prev.displayName || hit.displayName,
            }
          : prev,
      );
      setRows((prev) => {
        const i = prev.findIndex((r) => sameUser(r.username, username));
        const row: AccessRow = {
          username: u.username || username,
          displayName: u.displayName || hit.displayName,
          department: (u.department || hit.department || "").trim(),
          dbUserId: hit.id || null,
          typeRefs,
          canCreate: !!u.canCreate,
          canApprove: !!u.canApprove,
          canDownloadDiskette: u.canDownloadDiskette !== false,
          canDownloadDraft: !!u.canDownloadDraft,
          canObserve: !!u.canObserve,
        };
        if (i < 0) return [...prev, row];
        const next = [...prev];
        next[i] = { ...next[i]!, ...row, dbUserId: hit.id || next[i]!.dbUserId };
        return next;
      });
      applyFamilyFromRefs(typeRefs);
      if (typeRefs.length === 0) {
        setMsg("برای این کاربر هنوز نوعی در دیتابیس ذخیره نشده");
      } else {
        setMsg(
          `${typeRefs.length.toLocaleString("fa-IR")} نوع ذخیره‌شده بارگذاری شد`,
        );
      }
    } catch {
      /* keep local row */
    }
  }

  function setDepartment(value: string) {
    if (!selectedUser || !canEdit) return;
    upsertSelected(selectedUser, (row) => ({
      ...row,
      department: value.trim().slice(0, 100),
    }));
  }

  useEffect(() => {
    if (loading || preselectDone) return;
    const u = (searchParams.get("user") || "").trim();
    if (!u) {
      setPreselectDone(true);
      return;
    }
    const nameFromUrl = (searchParams.get("name") || "").trim();
    const hit = rows.find((r) => sameUser(r.username, u));
    const initialName =
      [nameFromUrl, hit?.displayName].find(
        (n) => n && n.toLowerCase() !== u.toLowerCase(),
      ) || u;

    selectDbUser({
      id: Number(hit?.dbUserId || 0),
      username: hit?.username || u,
      displayName: initialName,
      role: "",
      isAdmin: false,
      centerId: 0,
    });

    const needsName = initialName.toLowerCase() === u.toLowerCase();
    if (!needsName) {
      setPreselectDone(true);
      return;
    }

    let cancelled = false;
    void (async () => {
      try {
        // Enrich from HQ search + allowlist when URL/ACL only has UserID.
        const [searchRes, allowRes] = await Promise.all([
          fetch(`/api/settings/users?q=${encodeURIComponent(u)}`),
          fetch("/api/settings/users/allowlist"),
        ]);
        const searchData = await searchRes.json().catch(() => ({}));
        const allowData = await allowRes.json().catch(() => ({}));
        if (cancelled) return;
        const fromSearch = (searchData.users || []).find((x: DbUserHit) =>
          sameUser(x.username, u),
        ) as DbUserHit | undefined;
        const fromAllow = (allowData.users || []).find(
          (x: { username: string; displayName?: string; dbUserId?: number }) =>
            sameUser(x.username, u),
        ) as
          | { username: string; displayName?: string; dbUserId?: number }
          | undefined;
        const person = [fromSearch?.displayName, fromAllow?.displayName].find(
          (n) => n && n.toLowerCase() !== u.toLowerCase(),
        );
        if (fromAllow?.role) {
          const isPanelAdmin =
            String(fromAllow.role).toLowerCase() === "admin";
          setPanelAdminByUser((prev) => ({
            ...prev,
            [u.toLowerCase()]: isPanelAdmin,
          }));
        }
        if (person || fromSearch || fromAllow) {
          const uname = fromSearch?.username || fromAllow?.username || u;
          const isPanelAdmin =
            String(fromAllow?.role || "").toLowerCase() === "admin" ||
            !!panelAdminByUser[uname.toLowerCase()];
          selectDbUser({
            id: Number(
              fromSearch?.id || fromAllow?.dbUserId || hit?.dbUserId || 0,
            ),
            username: uname,
            displayName: person || initialName,
            department:
              (hit as AccessRow | undefined)?.department ||
              fromSearch?.department ||
              "",
            role: isPanelAdmin ? "admin" : "operator",
            isAdmin: isPanelAdmin,
            hqAdmin: !!fromSearch?.isAdmin,
            centerId: fromSearch?.centerId || 0,
          });
        }
      } catch {
        /* keep initial */
      } finally {
        if (!cancelled) setPreselectDone(true);
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one-shot from URL
  }, [loading, rows, searchParams, preselectDone]);

  function setFlag(
    field:
      | "canCreate"
      | "canApprove"
      | "canDownloadDiskette"
      | "canDownloadDraft"
      | "canObserve",
    value: boolean,
  ) {
    if (!selectedUser || !canEdit) return;
    upsertSelected(selectedUser, (row) => ({ ...row, [field]: value }));
  }

  async function setDbAdmin(isAdmin: boolean) {
    if (!selectedUser || !canManageAdmins) return;
    setAdminBusy(true);
    setError(null);
    setMsg(null);
    try {
      const res = await fetch("/api/settings/users/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: selectedUser.username, isAdmin }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.message || "تغییر ادمین ناموفق");
        return;
      }
      const key = selectedUser.username.toLowerCase();
      setPanelAdminByUser((prev) => ({ ...prev, [key]: isAdmin }));
      setSelectedUser({
        ...selectedUser,
        isAdmin,
        role: isAdmin ? "admin" : "operator",
      });
      setMsg(
        isAdmin
          ? "کاربر ادمین پنل شد"
          : "ادمین پنل برداشته شد — می‌توانید ایجاد/تایید/دیسکت را تنظیم کنید",
      );
      await loadPanelAdmins();
    } catch {
      setError("خطای شبکه در تغییر ادمین");
    } finally {
      setAdminBusy(false);
    }
  }

  function toggleType(ref: AccessTypeRef) {
    if (!selectedUser || !canEdit || selectedUser.isAdmin) return;
    const key = `${ref.family}:${ref.typeId}`;
    upsertSelected(selectedUser, (row) => {
      const has = row.typeRefs.some((t) => `${t.family}:${t.typeId}` === key);
      return {
        ...row,
        typeRefs: has
          ? row.typeRefs.filter((t) => `${t.family}:${t.typeId}` !== key)
          : [...row.typeRefs, ref],
      };
    });
  }

  /** Select or clear every type currently shown (full list or search filter). */
  function setVisibleTypes(select: boolean) {
    if (!selectedUser || !canEdit || selectedUser.isAdmin) return;
    if (typeOptions.length === 0) return;
    const visibleKeys = new Set(
      typeOptions.map((t) => `${t.family}:${t.typeId}`),
    );
    upsertSelected(selectedUser, (row) => {
      const kept = row.typeRefs.filter(
        (t) => !visibleKeys.has(`${t.family}:${t.typeId}`),
      );
      return {
        ...row,
        typeRefs: select ? [...kept, ...typeOptions] : kept,
      };
    });
  }

  function isGranted(ref: AccessTypeRef) {
    if (selectedUser?.isAdmin) return true;
    if (!current) return false;
    return current.typeRefs.some(
      (t) => t.family === ref.family && t.typeId === ref.typeId,
    );
  }

  const grantedForFamily = useMemo(() => {
    if (selectedUser?.isAdmin) return typeOptions;
    if (!current) return [];
    return current.typeRefs.filter((t) => t.family === family);
  }, [current, family, selectedUser?.isAdmin, typeOptions]);

  const grantSummary = useMemo(() => {
    if (selectedUser?.isAdmin) return "همه انواع (ادمین)";
    if (!current?.typeRefs?.length) return "بدون نوع ذخیره‌شده";
    const y = current.typeRefs.filter((t) => t.family === "yarane").length;
    const m = current.typeRefs.filter((t) => t.family === "mostamari").length;
    return `${y.toLocaleString("fa-IR")} یارانه · ${m.toLocaleString("fa-IR")} مستمری`;
  }, [current, selectedUser?.isAdmin]);

  const visibleAllSelected = useMemo(() => {
    if (!typeOptions.length) return false;
    if (selectedUser?.isAdmin) return true;
    if (!current) return false;
    return typeOptions.every((t) =>
      current.typeRefs.some(
        (g) => g.family === t.family && g.typeId === t.typeId,
      ),
    );
  }, [typeOptions, current, selectedUser?.isAdmin]);

  const visibleSomeSelected = useMemo(() => {
    if (!typeOptions.length) return false;
    if (selectedUser?.isAdmin) return true;
    if (!current) return false;
    return typeOptions.some((t) =>
      current.typeRefs.some(
        (g) => g.family === t.family && g.typeId === t.typeId,
      ),
    );
  }, [typeOptions, current, selectedUser?.isAdmin]);

  async function save() {
    if (!canEdit) return;
    const target =
      current ||
      (selectedUser ? blankRow(selectedUser) : null) ||
      rows[0] ||
      null;
    if (!target?.username) {
      setError("ابتدا یک کاربر انتخاب کنید");
      return;
    }
    setSaving(true);
    setError(null);
    setMsg(null);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 20000);
    try {
      // Save only the selected user into App DB — works on prod/lab/replica.
      const res = await fetch("/api/settings/access", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        signal: ctrl.signal,
        body: JSON.stringify({
          enforced: true,
          user: target,
          // Saving ACL for a non–panel-admin always demotes Role=admin → operator
          // so ایجاد/تایید/دیسکت flags are honored at login.
          panelAdmin: !!selectedUser?.isAdmin,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setError(data.message || "ذخیره ناموفق");
        return;
      }
      setMsg(`دسترسی‌های «${target.username}» ذخیره شد`);
      // Keep the exact flags we just saved — never let a stale/default payload
      // re-check ایجاد/تایید after a successful write.
      const saved: AccessRow = {
        ...target,
        typeRefs: Array.isArray(target.typeRefs) ? target.typeRefs : [],
        canCreate: !!target.canCreate,
        canApprove: !!target.canApprove,
        canDownloadDiskette: target.canDownloadDiskette !== false,
        canDownloadDraft: !!target.canDownloadDraft,
        canObserve: !!target.canObserve,
      };
      setRows((prev) => {
        const server = Array.isArray(data.users) ? data.users : [];
        const mapped = server.map((u: AccessRow) => ({
          ...u,
          typeRefs: Array.isArray(u.typeRefs) ? u.typeRefs : [],
          canCreate: !!u.canCreate,
          canApprove: !!u.canApprove,
          canDownloadDiskette: u.canDownloadDiskette !== false,
          canDownloadDraft: !!u.canDownloadDraft,
          canObserve: !!u.canObserve,
        }));
        const base = mapped.length ? mapped : prev;
        const i = base.findIndex((r) => sameUser(r.username, saved.username));
        if (i < 0) return [...base, saved];
        const next = [...base];
        next[i] = {
          ...next[i]!,
          ...saved,
          typeRefs: saved.typeRefs,
        };
        return next;
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setError(
          "ذخیره طول کشید — اتصال دیتابیس پنل (App DB) را بررسی کنید و دوباره تلاش کنید",
        );
      } else {
        const detail =
          err instanceof Error && err.message ? ` — ${err.message}` : "";
        setError(`خطا در ذخیره${detail}`);
      }
    } finally {
      clearTimeout(timer);
      setSaving(false);
    }
  }

  if (loading) {
    return <LoadingBlock label="بارگذاری دسترسی‌ها…" />;
  }

  return (
    <div className="space-y-4">
      <div className="panel p-4 space-y-2">
        <h2 className="font-semibold text-lg">دسترسی انواع تراکنش</h2>
        {!canEdit ? (
          <div className="rounded-xl bg-[#fff1db] text-[#a15c00] px-3 py-2 text-sm">
            حساب شما اجازه ویرایش ندارد.
          </div>
        ) : null}
        {error ? (
          <div className="rounded-xl bg-[#fde6e9] text-[var(--bad)] px-3 py-2 text-sm">{error}</div>
        ) : null}
        {msg ? <div className="text-xs text-[var(--brand)]">{msg}</div> : null}
      </div>

      <div className="panel p-4 space-y-4">
        <div className="field">
          <label htmlFor="acl-user-q">۱. جستجوی کاربر در دیتابیس</label>
          <input
            id="acl-user-q"
            value={userQ}
            onChange={(e) => {
              setUserQ(e.target.value);
              setSelectedUser(null);
            }}
            placeholder="نام یا نام کاربری…"
            autoComplete="off"
          />
          {userSearching ? (
            <div className="mt-2">
              <LoadingSpinner size="sm" inline />
            </div>
          ) : null}
          {userHits.length > 0 && !selectedUser ? (
            <ul className="mt-2 w-full max-h-56 overflow-auto rounded-xl border border-[var(--line)] bg-[var(--paper)] divide-y divide-[var(--line)]">
              {userHits.map((u) => (
                <li key={u.id}>
                  <button
                    type="button"
                    className="w-full text-right px-3 py-2.5 text-sm hover:bg-[var(--paper-2)] transition-colors"
                    onClick={() => selectDbUser(u)}
                  >
                    <span className="font-semibold">{userLabel(u)}</span>
                    <span className="text-[11px] text-[var(--ink-soft)] ms-2">
                      {u.username}
                      {u.isAdmin ? " · ادمین پنل" : ""}
                      {u.hqAdmin && !u.isAdmin ? " · ادمین HQ" : ""}
                      {u.centerId ? ` · مرکز ${u.centerId}` : ""}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>

        {selectedUser ? (
          <div className="rounded-xl border border-[var(--line)] px-3 py-2 text-sm space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                انتخاب‌شده:{" "}
                <strong>{userLabel(selectedUser)}</strong>
                <span className="text-[var(--ink-soft)] text-xs ms-2">
                  {selectedUser.username}
                  {selectedUser.id ? ` · #${selectedUser.id}` : ""}
                  {" · "}
                  {selectedUser.isAdmin ? "ادمین" : "اپراتور"}
                  {selectedUser.hqAdmin && !selectedUser.isAdmin
                    ? " · ادمین HQ"
                    : ""}
                </span>
              </div>
              <div className="flex flex-wrap gap-3 text-xs items-center">
                <label className="inline-flex items-center gap-2" title="اجازه ساخت تراکنش جدید در ویزارد">
                  <input
                    type="checkbox"
                    checked={
                      selectedUser.isAdmin
                        ? true
                        : current
                          ? !!current.canCreate
                          : true
                    }
                    disabled={!canEdit || selectedUser.isAdmin}
                    onChange={(e) => setFlag("canCreate", e.target.checked)}
                  />
                  ایجاد
                </label>
                <label className="inline-flex items-center gap-2" title="اجازه تایید نهایی تراکنش در ویزارد">
                  <input
                    type="checkbox"
                    checked={
                      selectedUser.isAdmin
                        ? true
                        : current
                          ? !!current.canApprove
                          : true
                    }
                    disabled={!canEdit || selectedUser.isAdmin}
                    onChange={(e) => setFlag("canApprove", e.target.checked)}
                  />
                  تایید
                </label>
                <label
                  className="inline-flex items-center gap-2"
                  title="اجازه دانلود دیسکت بانک / یارانه (بدون نیاز به ایجاد یا تایید)"
                >
                  <input
                    type="checkbox"
                    checked={
                      selectedUser.isAdmin
                        ? true
                        : current
                          ? current.canDownloadDiskette !== false
                          : true
                    }
                    disabled={!canEdit || selectedUser.isAdmin}
                    onChange={(e) =>
                      setFlag("canDownloadDiskette", e.target.checked)
                    }
                  />
                  دانلود دیسکت
                </label>
                <label
                  className="inline-flex items-center gap-2"
                  title="اجازه دانلود دیسکت قبل از تایید (پیش‌نویس) و فایل برگشتی بانک"
                >
                  <input
                    type="checkbox"
                    checked={
                      selectedUser.isAdmin
                        ? true
                        : current
                          ? !!current.canDownloadDraft
                          : false
                    }
                    disabled={!canEdit || selectedUser.isAdmin}
                    onChange={(e) =>
                      setFlag("canDownloadDraft", e.target.checked)
                    }
                  />
                  دانلود پیش‌نویس
                </label>
                <label
                  className="inline-flex items-center gap-2"
                  title="مشاهده همه تراکنش‌ها (بدون محدودیت نوع)"
                >
                  <input
                    type="checkbox"
                    checked={
                      selectedUser.isAdmin
                        ? true
                        : current
                          ? !!current.canObserve
                          : false
                    }
                    disabled={!canEdit || selectedUser.isAdmin}
                    onChange={(e) => setFlag("canObserve", e.target.checked)}
                  />
                  مشاهده
                </label>
                {canManageAdmins ? (
                  <label
                    className="inline-flex items-center gap-2"
                    title="ادمین پنل دیسکت (نه ادمین HQ ارمغان)"
                  >
                    <input
                      type="checkbox"
                      checked={!!selectedUser.isAdmin}
                      disabled={adminBusy}
                      onChange={(e) => void setDbAdmin(e.target.checked)}
                    />
                    ادمین پنل
                  </label>
                ) : null}
              </div>
            </div>
            {selectedUser.isAdmin ? (
              <div className="text-xs rounded-lg bg-[#e8f6f4] text-[var(--brand)] px-3 py-2 leading-6">
                این کاربر <strong>ادمین</strong> است — انواع قابل تغییر نیستند.
              </div>
            ) : null}
            <div className="field max-w-sm">
              <label htmlFor="acl-dept">واحد سازمانی (اختیاری)</label>
              <input
                id="acl-dept"
                value={current?.department || ""}
                onChange={(e) => setDepartment(e.target.value)}
                placeholder="مثلاً مالی — اگر در ۱۵۵ نبود خالی بگذارید"
                disabled={!canEdit}
                autoComplete="off"
              />
              <p className="text-[11px] text-[var(--ink-soft)] mt-1 leading-5">
                از HQ فقط وقتی پر می‌شود که در CenterPersonnel ثبت شده باشد؛ وگرنه اینجا
                دستی وارد کنید.
              </p>
            </div>
          </div>
        ) : null}

        {selectedUser && current ? (
          <div className="rounded-xl border border-[var(--line)] bg-[var(--paper-2)] px-3 py-3 space-y-2">
            <div className="text-sm font-semibold">دسترسی‌های ذخیره‌شده</div>
            {selectedUser.isAdmin ? (
              <p className="text-xs text-[var(--ink-soft)] leading-6">
                ادمین پنل — همه انواع بدون محدودیت.
              </p>
            ) : current.typeRefs.length === 0 ? (
              <p className="text-xs text-[var(--ink-soft)] leading-6">
                هنوز نوعی برای این کاربر ذخیره نشده (یا در تب پایین انتخاب و ذخیره
                کنید).
              </p>
            ) : (
              <ul className="flex flex-wrap gap-2">
                {current.typeRefs.map((t) => (
                  <li
                    key={`${t.family}:${t.typeId}`}
                    title={t.description || t.label || t.typeId}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--brand)]/30 bg-[#e8f6f4] px-2.5 py-1.5 text-xs"
                  >
                    <span className="text-[10px] text-[var(--ink-soft)]">
                      {t.family === "mostamari" ? "مستمری" : "یارانه"}
                    </span>
                    <span>{t.label || t.typeId}</span>
                    {canEdit ? (
                      <button
                        type="button"
                        className="text-[var(--bad)] ms-1"
                        title="حذف از لیست (بعد ذخیره کنید)"
                        onClick={() => toggleType(t)}
                      >
                        ×
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : null}

        <div className="field">
          <label>۲. خانواده دیسکت</label>
          <div className="flex flex-wrap gap-2 mt-2">
            {(
              [
                { id: "yarane" as const, label: "یارانه" },
                { id: "mostamari" as const, label: "مستمری" },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                className={`btn text-xs ${family === f.id ? "btn-primary" : "btn-ghost"}`}
                onClick={() => {
                  setFamily(f.id);
                  setTypeQ("");
                }}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="field">
          <label htmlFor="acl-type-q">۳. جستجوی نوع و دادن دسترسی</label>
          <input
            id="acl-type-q"
            value={typeQ}
            onChange={(e) => setTypeQ(e.target.value)}
            placeholder={
              family === "yarane"
                ? "مثلاً CBR، شبانه، شماره محل تأمین…"
                : "مثلاً امداد، هدفمندی، Ky…"
            }
            disabled={!selectedUser}
          />
        </div>

        {selectedUser ? (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs text-[var(--ink-soft)]">
                {typeLoading ? "…" : `${typeOptions.length} نتیجه`}
                {" · "}
                {grantSummary}
                {selectedUser.isAdmin
                  ? ""
                  : grantedForFamily.length
                    ? ` · در این تب: ${grantedForFamily.length.toLocaleString("fa-IR")}`
                    : " · در این تب: ۰"}
                {typeQ.trim() ? " · فیلتر جستجو فعال" : ""}
              </div>
              {canEdit && !selectedUser.isAdmin && typeOptions.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="btn btn-ghost text-xs py-1 px-2"
                    disabled={visibleAllSelected}
                    onClick={() => setVisibleTypes(true)}
                    title={
                      typeQ.trim()
                        ? "تیک زدن همه نتایج همین جستجو"
                        : "تیک زدن همه انواع نمایش‌داده‌شده"
                    }
                  >
                    انتخاب همه نتایج
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost text-xs py-1 px-2"
                    disabled={!visibleSomeSelected}
                    onClick={() => setVisibleTypes(false)}
                    title={
                      typeQ.trim()
                        ? "برداشتن تیک همه نتایج همین جستجو"
                        : "برداشتن تیک همه انواع نمایش‌داده‌شده"
                    }
                  >
                    حذف همه نتایج
                  </button>
                </div>
              ) : null}
            </div>
            <div className="grid sm:grid-cols-2 gap-2 max-h-[42vh] overflow-auto border border-[var(--line)] rounded-xl p-3">
              {typeOptions.length === 0 ? (
                <div className="text-sm text-[var(--ink-soft)] col-span-2 py-4 text-center">
                  نوعی یافت نشد
                </div>
              ) : (
                [...typeOptions]
                  .sort((a, b) => {
                    const aOn = isGranted(a) ? 0 : 1;
                    const bOn = isGranted(b) ? 0 : 1;
                    return aOn - bOn;
                  })
                  .map((t) => {
                  const on = isGranted(t);
                  const locked = !canEdit || selectedUser.isAdmin;
                  return (
                    <button
                      key={`${t.family}:${t.typeId}`}
                      type="button"
                      disabled={locked}
                      title={t.description || t.label}
                      onClick={() => toggleType(t)}
                      className={`flex items-start gap-2 text-xs rounded-lg px-2 py-2 text-right transition-colors ${
                        on ? "bg-[#e8f6f4]" : "hover:bg-[var(--paper-2)]"
                      } ${locked ? "opacity-60 cursor-not-allowed" : "cursor-pointer"}`}
                    >
                      <span
                        className={`mt-0.5 inline-block h-3.5 w-3.5 shrink-0 rounded border ${
                          on
                            ? "border-[var(--brand)] bg-[var(--brand)]"
                            : "border-[var(--line)] bg-white"
                        }`}
                        aria-hidden
                      />
                      <span
                        className="min-w-0 truncate"
                        title={t.description || t.label}
                      >
                        {t.label}
                      </span>
                    </button>
                  );
                })
              )}
            </div>

            {canEdit ? (
              <button
                type="button"
                className="btn btn-primary"
                disabled={saving}
                onClick={save}
              >
                {saving ? "…" : "ذخیره دسترسی‌ها"}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

    </div>
  );
}
