"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { Department, DepartmentOrgNode } from "@/lib/types";
import { buildOrgTreeForest } from "@/lib/dept-hierarchy";

export type UserOrgLevelRow = {
  departmentId: string;
  departmentName: string;
  orgNodeId: string;
  orgNodeName: string;
  title?: string | null;
};

type Props = {
  open: boolean;
  userKey: string;
  displayName: string;
  departments: Department[];
  initialDepartmentId?: string | null;
  initialLevels?: UserOrgLevelRow[];
  onClose: () => void;
  onSaved?: () => void;
  rtl?: boolean;
};

export function UserOrgLevelModal({
  open,
  userKey,
  displayName,
  departments,
  initialDepartmentId,
  initialLevels = [],
  onClose,
  onSaved,
  rtl = true,
}: Props) {
  const [deptId, setDeptId] = useState("");
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const prefer =
      initialDepartmentId ||
      initialLevels[0]?.departmentId ||
      departments.find((d) => d.id === "dept-org")?.id ||
      departments.find((d) => (d.orgTree || []).length > 0)?.id ||
      departments[0]?.id ||
      "";
    setDeptId(prefer);
    const levelForDept = initialLevels.find((l) => l.departmentId === prefer);
    setSelectedNodeId(levelForDept?.orgNodeId || null);
    setError(null);
  }, [open, initialDepartmentId, initialLevels, departments]);

  const activeDept = useMemo(
    () => departments.find((d) => d.id === deptId) || null,
    [departments, deptId],
  );

  const forest = useMemo(
    () => buildOrgTreeForest(activeDept?.orgTree || []),
    [activeDept],
  );

  if (!open) return null;

  function onDeptChange(nextId: string) {
    setDeptId(nextId);
    const levelForDept = initialLevels.find((l) => l.departmentId === nextId);
    setSelectedNodeId(levelForDept?.orgNodeId || null);
  }

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "assign_org_level",
          key: userKey,
          departmentId: deptId,
          orgNodeId: selectedNodeId,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "assign_failed");
      onSaved?.();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "assign_failed");
    } finally {
      setBusy(false);
    }
  }

  function renderTree(
    nodes: ReturnType<typeof buildOrgTreeForest>,
    depth = 0,
  ): ReactNode {
    return nodes.map((n: DepartmentOrgNode & { children: typeof nodes }) => {
      const selected = selectedNodeId === n.id;
      return (
        <li key={n.id} style={{ marginInlineStart: depth * 14 }}>
          <button
            type="button"
            className={`share-modal__tree-btn${selected ? " is-selected" : ""}`}
            onClick={() => setSelectedNodeId(n.id)}
          >
            <span className="share-modal__tree-mark" aria-hidden>
              {selected ? "✓" : "○"}
            </span>
            <span>
              <strong>{n.name}</strong>
              {n.title ? <em> · {n.title}</em> : null}
            </span>
          </button>
          {n.children?.length ? (
            <ul className="share-modal__tree">{renderTree(n.children, depth + 1)}</ul>
          ) : null}
        </li>
      );
    });
  }

  return (
    <div
      className="share-modal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="share-modal share-modal--wide"
        role="dialog"
        aria-modal="true"
        aria-labelledby="user-level-title"
        dir={rtl ? "rtl" : "ltr"}
      >
        <header className="share-modal__head">
          <h2 id="user-level-title">
            {rtl ? "سطح سازمانی کاربر" : "User org level"}
          </h2>
          <button type="button" className="share-modal__close" onClick={onClose}>
            ×
          </button>
        </header>
        <p className="share-modal__sub">{displayName}</p>
        <p className="share-modal__hint">
          {rtl
            ? "با انتخاب سطح در درخت حوزه، تمام اسنادِ همان سطح/زیرمجموعه (و اسناد اشتراک‌شده با آن حوزه) برای این کاربر و RAG باز می‌شود."
            : "Assign an org-tree level. Docs shared to that level/subtree (and that department) become visible to this user and to RAG."}
        </p>

        <label className="share-modal__search">
          <span>{rtl ? "حوزه" : "Department"}</span>
          <select value={deptId} onChange={(e) => onDeptChange(e.target.value)}>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </label>

        {!forest.length ? (
          <p className="share-modal__empty">
            {rtl
              ? "درخت سازمانی این حوزه خالی است. ابتدا در تب ادارات درخت را تعریف کنید."
              : "This department has no org tree. Define it under Departments first."}
          </p>
        ) : (
          <ul className="share-modal__tree">{renderTree(forest)}</ul>
        )}

        <div className="share-modal__selected">
          <strong>{rtl ? "سطح انتخاب‌شده" : "Selected level"}</strong>
          <p>
            {selectedNodeId
              ? (activeDept?.orgTree || []).find((n) => n.id === selectedNodeId)
                  ?.name || selectedNodeId
              : rtl
                ? "هیچ سطحی انتخاب نشده (پاک‌سازی سطح این حوزه)"
                : "No level (clears assignment in this department)"}
          </p>
          {selectedNodeId ? (
            <button
              type="button"
              className="share-modal__clear"
              onClick={() => setSelectedNodeId(null)}
            >
              {rtl ? "پاک کردن سطح" : "Clear level"}
            </button>
          ) : null}
        </div>

        {error ? <p className="share-modal__error">{error}</p> : null}

        <footer className="share-modal__foot">
          <button type="button" onClick={onClose} disabled={busy}>
            {rtl ? "انصراف" : "Cancel"}
          </button>
          <button
            type="button"
            className="is-primary"
            disabled={busy || !deptId}
            onClick={() => void save()}
          >
            {busy ? "…" : rtl ? "ذخیره سطح" : "Save level"}
          </button>
        </footer>
      </div>
    </div>
  );
}
