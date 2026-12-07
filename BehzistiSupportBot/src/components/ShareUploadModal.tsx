"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { DepartmentOrgNode, KnowledgeShareTarget } from "@/lib/types";
import { OrgChart } from "@/components/OrgChart";

type SearchHit = {
  type: KnowledgeShareTarget["type"];
  id: string;
  label: string;
  meta?: string;
  departmentId?: string;
};

type DeptOption = {
  id: string;
  name: string;
  orgTree: DepartmentOrgNode[];
};

type TeamOption = { id: string; name: string; departmentId: string };

type ModeId = "tree" | "list" | "user" | "role" | "team" | "department";

type UnifiedHit = {
  group: ModeId;
  type: KnowledgeShareTarget["type"];
  id: string;
  label: string;
  meta?: string;
  departmentId?: string;
};

type Props = {
  open: boolean;
  uploadId: string;
  uploadTitle: string;
  initialShares?: KnowledgeShareTarget[];
  onClose: () => void;
  onSaved?: (shares: KnowledgeShareTarget[]) => void;
  rtl?: boolean;
};

export function ShareUploadModal({
  open,
  uploadId,
  initialShares = [],
  onClose,
  onSaved,
  rtl = true,
}: Props) {
  const [q, setQ] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [apiHits, setApiHits] = useState<SearchHit[]>([]);
  const [departments, setDepartments] = useState<DeptOption[]>([]);
  const [teams, setTeams] = useState<TeamOption[]>([]);
  const [roles, setRoles] = useState<string[]>([]);
  const [shares, setShares] = useState<KnowledgeShareTarget[]>(initialShares);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [treeDeptId, setTreeDeptId] = useState("");
  const [focusNodeId, setFocusNodeId] = useState<string | null>(null);
  const searchWrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setShares(initialShares);
      setQ("");
      setSearchOpen(false);
      setError(null);
      setFocusNodeId(null);
    }
  }, [open, initialShares]);

  useEffect(() => {
    if (!open) return;
    void (async () => {
      const res = await fetch(`/api/knowledge/share?q=`, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) return;
      const depts = (data.departments || []) as DeptOption[];
      setDepartments(depts);
      setTeams((data.teams || []) as TeamOption[]);
      setRoles((data.roles || []) as string[]);
      const org =
        depts.find((d) => d.id === "dept-org") ||
        depts.find((d) => (d.orgTree || []).length > 0) ||
        depts[0];
      if (org) setTreeDeptId(org.id);
    })();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => {
      void (async () => {
        const res = await fetch(
          `/api/knowledge/share?q=${encodeURIComponent(q)}`,
          { cache: "no-store" },
        );
        const data = await res.json();
        if (res.ok) setApiHits((data.results || []) as SearchHit[]);
      })();
    }, 160);
    return () => window.clearTimeout(t);
  }, [q, open]);

  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      if (!searchWrapRef.current?.contains(e.target as Node)) {
        setSearchOpen(false);
      }
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  const activeDept = useMemo(
    () => departments.find((d) => d.id === treeDeptId) || null,
    [departments, treeDeptId],
  );

  const selectedOrgIds = useMemo(
    () =>
      shares.filter((s) => s.type === "org_node").map((s) => s.id),
    [shares],
  );

  const unifiedHits = useMemo((): UnifiedHit[] => {
    const needle = q.trim().toLowerCase();
    const out: UnifiedHit[] = [];

    for (const n of activeDept?.orgTree || []) {
      if (
        !needle ||
        n.name.toLowerCase().includes(needle) ||
        (n.title || "").toLowerCase().includes(needle) ||
        (n.kind || "").toLowerCase().includes(needle) ||
        n.id.toLowerCase().includes(needle)
      ) {
        out.push({
          group: "tree",
          type: "org_node",
          id: n.id,
          label: n.name,
          meta: [n.title, n.kind].filter(Boolean).join(" · ") || undefined,
          departmentId: activeDept?.id,
        });
      }
    }

    for (const h of apiHits) {
      if (h.type === "user") {
        out.push({
          group: "user",
          type: "user",
          id: h.id,
          label: h.label,
          meta: h.meta,
        });
      } else if (h.type === "role") {
        out.push({
          group: "role",
          type: "role",
          id: h.id,
          label: h.label,
          meta: h.meta,
        });
      } else if (h.type === "team") {
        out.push({
          group: "team",
          type: "team",
          id: h.id,
          label: h.label,
          meta: h.meta,
          departmentId: h.departmentId,
        });
      } else if (h.type === "department") {
        out.push({
          group: "department",
          type: "department",
          id: h.id,
          label: h.label,
          meta: h.meta,
        });
      }
    }

    for (const r of roles) {
      if (!needle || r.toLowerCase().includes(needle)) {
        if (!out.some((x) => x.group === "role" && x.id === r)) {
          out.push({ group: "role", type: "role", id: r, label: r });
        }
      }
    }
    for (const t of teams) {
      if (!needle || t.name.toLowerCase().includes(needle)) {
        if (!out.some((x) => x.group === "team" && x.id === t.id)) {
          out.push({
            group: "team",
            type: "team",
            id: t.id,
            label: t.name,
            departmentId: t.departmentId,
          });
        }
      }
    }
    for (const d of departments) {
      if (!needle || d.name.toLowerCase().includes(needle)) {
        if (!out.some((x) => x.group === "department" && x.id === d.id)) {
          out.push({
            group: "department",
            type: "department",
            id: d.id,
            label: d.name,
          });
        }
      }
    }

    return out;
  }, [q, activeDept, apiHits, roles, teams, departments]);

  const groupedHits = useMemo(() => {
    const order: ModeId[] = ["tree", "user", "role", "team", "department"];
    return order
      .map((g) => ({
        group: g,
        items: unifiedHits.filter((h) => h.group === g).slice(0, 12),
      }))
      .filter((g) => g.items.length > 0);
  }, [unifiedHits]);

  if (!open) return null;

  function isSelected(type: KnowledgeShareTarget["type"], id: string) {
    return shares.some((s) => s.type === type && s.id === id);
  }

  function toggleShare(target: KnowledgeShareTarget) {
    if (isSelected(target.type, target.id)) {
      setShares((prev) =>
        prev.filter((s) => !(s.type === target.type && s.id === target.id)),
      );
      return;
    }
    setShares((prev) => [...prev, target]);
  }

  function toggleOrgNode(node: DepartmentOrgNode) {
    if (!activeDept) return;
    toggleShare({
      type: "org_node",
      id: node.id,
      label: `${node.name}${node.title ? ` (${node.title})` : ""}`,
      departmentId: activeDept.id,
      cascade: "subtree",
    });
  }

  function removeShare(target: KnowledgeShareTarget) {
    setShares((prev) =>
      prev.filter((s) => !(s.type === target.type && s.id === target.id)),
    );
  }

  function focusFromSearch(hit: UnifiedHit) {
    if (hit.type === "org_node") {
      if (hit.departmentId && hit.departmentId !== treeDeptId) {
        setTreeDeptId(hit.departmentId);
      }
      setSearchOpen(false);
      setFocusNodeId(hit.id);
      return;
    }
    toggleShare({
      type: hit.type,
      id: hit.id,
      label: hit.label,
      departmentId: hit.departmentId,
    });
    setSearchOpen(false);
  }

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/knowledge/share", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ uploadId, shares }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "share_failed");
      onSaved?.(data.item?.shares || shares);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "share_failed");
    } finally {
      setBusy(false);
    }
  }

  const typeLabel = (t: string) => {
    if (rtl) {
      if (t === "user") return "کاربر";
      if (t === "team") return "تیم";
      if (t === "department") return "حوزه";
      if (t === "org_node") return "سطح سازمانی";
      if (t === "role") return "نقش";
    }
    if (t === "org_node") return "org level";
    return t;
  };

  const modeLabel = (m: ModeId) => {
    if (rtl) {
      if (m === "tree" || m === "list") return "ساختار سازمانی";
      if (m === "user") return "نام کاربری";
      if (m === "role") return "نقش";
      if (m === "team") return "تیم";
      if (m === "department") return "حوزه";
    }
    if (m === "tree" || m === "list") return "org structure";
    if (m === "user") return "Username";
    if (m === "role") return "Role";
    if (m === "team") return "Team";
    return "Dept";
  };

  return (
    <div
      className="share-modal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="share-modal share-modal--xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="share-modal-title"
        dir={rtl ? "rtl" : "ltr"}
      >
        <header className="share-modal__head">
          <h2 id="share-modal-title">
            {rtl ? "دسترسی سند" : "Document access"}
          </h2>
          <button type="button" className="share-modal__close" onClick={onClose}>
            ×
          </button>
        </header>

        <div className="share-modal__global-search" ref={searchWrapRef}>
          <div className="share-modal__search">
            <input
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setSearchOpen(true);
              }}
              onFocus={() => setSearchOpen(true)}
              placeholder={rtl ? "جستجو…" : "Search…"}
              aria-label={rtl ? "جستجو" : "Search"}
              autoFocus
            />
          </div>
          {searchOpen && (q.trim() || groupedHits.length) ? (
            <div className="share-modal__suggest">
              {!groupedHits.length ? (
                <p className="share-modal__empty">
                  {rtl ? "نتیجه‌ای نیست" : "No results"}
                </p>
              ) : (
                groupedHits.map((g) => (
                  <div key={g.group} className="share-modal__suggest-group">
                    <div className="share-modal__suggest-label">
                      {modeLabel(g.group)}
                    </div>
                    <ul>
                      {g.items.map((hit) => {
                        const on = isSelected(hit.type, hit.id);
                        return (
                          <li key={`${g.group}:${hit.type}:${hit.id}`}>
                            <button
                              type="button"
                              className={`share-modal__suggest-row${on ? " is-on" : ""}`}
                              onClick={() => focusFromSearch(hit)}
                            >
                              <span className="share-modal__suggest-tag">
                                {typeLabel(hit.type)}
                              </span>
                              <span className="share-modal__suggest-text">
                                {on ? "✓ " : ""}
                                {hit.label}
                                {hit.meta ? (
                                  <em> · {hit.meta}</em>
                                ) : null}
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))
              )}
            </div>
          ) : null}
        </div>

        <div className="share-modal__chart-panel">
          <OrgChart
            nodes={activeDept?.orgTree || []}
            selectedIds={selectedOrgIds}
            focusId={focusNodeId}
            rtl={rtl}
            onToggleSelect={toggleOrgNode}
            onFocusChange={setFocusNodeId}
          />
        </div>

        <div className="share-modal__selected">
          <strong>
            {rtl
              ? `دسترسی‌های ذخیره‌شده (${shares.length})`
              : `Saved grants (${shares.length})`}
          </strong>
          {!shares.length ? (
            <p>{rtl ? "هنوز موردی انتخاب نشده" : "Nothing selected yet"}</p>
          ) : (
            <ul className="share-modal__selected-scroll">
              {shares.map((s) => (
                <li key={`${s.type}:${s.id}`}>
                  <span>
                    <em className="share-modal__chip">{typeLabel(s.type)}</em>{" "}
                    {s.label || s.id}
                  </span>
                  <button type="button" onClick={() => removeShare(s)}>
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {error ? <p className="share-modal__error">{error}</p> : null}

        <footer className="share-modal__foot">
          <button type="button" onClick={onClose} disabled={busy}>
            {rtl ? "انصراف" : "Cancel"}
          </button>
          <button
            type="button"
            className="is-primary"
            disabled={busy}
            onClick={() => void save()}
          >
            {busy ? "…" : rtl ? "ذخیره دسترسی" : "Save access"}
          </button>
        </footer>
      </div>
    </div>
  );
}
