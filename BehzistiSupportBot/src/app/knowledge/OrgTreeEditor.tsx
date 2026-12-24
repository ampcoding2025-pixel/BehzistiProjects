"use client";

import { useMemo, useState, type ReactNode } from "react";
import type { DepartmentOrgNode, LiveAgent } from "@/lib/types";
import { buildOrgTreeForest } from "@/lib/dept-hierarchy";
import "./org-tree.css";

type Props = {
  departmentId: string;
  departmentName: string;
  nodes: DepartmentOrgNode[];
  agents: LiveAgent[];
  busy?: boolean;
  rtl?: boolean;
  onSave: (nodes: DepartmentOrgNode[]) => Promise<void> | void;
};

function newId() {
  return `org-${Math.random().toString(36).slice(2, 10)}`;
}

export function OrgTreeEditor({
  departmentId,
  departmentName,
  nodes,
  agents,
  busy,
  rtl = true,
  onSave,
}: Props) {
  const [draft, setDraft] = useState<DepartmentOrgNode[]>(() =>
    nodes.map((n) => ({ ...n, memberIds: [...(n.memberIds || [])] })),
  );
  const [selectedId, setSelectedId] = useState<string | null>(
    nodes[0]?.id || null,
  );
  const [msg, setMsg] = useState<string | null>(null);

  const forest = useMemo(() => buildOrgTreeForest(draft), [draft]);
  const selected = draft.find((n) => n.id === selectedId) || null;
  const activeAgents = agents.filter((a) => !a.deleted);

  function addRoot() {
    const id = newId();
    setDraft((prev) => [
      ...prev,
      {
        id,
        parentId: null,
        name: rtl ? "سطح جدید" : "New level",
        title: rtl ? "مدیر" : "Manager",
        memberIds: [],
        sortOrder: prev.length,
      },
    ]);
    setSelectedId(id);
  }

  function addChild(parentId: string) {
    const id = newId();
    setDraft((prev) => [
      ...prev,
      {
        id,
        parentId,
        name: rtl ? "زیرسطح جدید" : "New child",
        title: rtl ? "کارشناس" : "Specialist",
        memberIds: [],
        sortOrder: prev.filter((n) => n.parentId === parentId).length,
      },
    ]);
    setSelectedId(id);
  }

  function removeNode(id: string) {
    setDraft((prev) => {
      const drop = new Set<string>([id]);
      let grew = true;
      while (grew) {
        grew = false;
        for (const n of prev) {
          if (n.parentId && drop.has(n.parentId) && !drop.has(n.id)) {
            drop.add(n.id);
            grew = true;
          }
        }
      }
      const next = prev.filter((n) => !drop.has(n.id));
      if (selectedId && drop.has(selectedId)) {
        setSelectedId(next[0]?.id || null);
      }
      return next;
    });
  }

  function updateSelected(patch: Partial<DepartmentOrgNode>) {
    if (!selectedId) return;
    setDraft((prev) =>
      prev.map((n) => (n.id === selectedId ? { ...n, ...patch } : n)),
    );
  }

  async function save() {
    setMsg(null);
    try {
      await onSave(draft);
      setMsg(rtl ? "ساختار سلسله‌مراتبی ذخیره شد" : "Hierarchy saved");
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "save_failed");
    }
  }

  function renderNode(
    node: ReturnType<typeof buildOrgTreeForest>[number],
    depth: number,
  ): ReactNode {
    const open = selectedId === node.id;
    return (
      <li key={node.id}>
        <button
          type="button"
          className={`org-tree__node${open ? " is-active" : ""}`}
          style={{ paddingInlineStart: `${0.75 + depth * 1.1}rem` }}
          onClick={() => setSelectedId(node.id)}
        >
          <span className="org-tree__node-name">{node.name}</span>
          {node.title ? (
            <span className="org-tree__node-title">{node.title}</span>
          ) : null}
          <span className="org-tree__node-count">
            {(node.memberIds || []).length}
          </span>
        </button>
        {node.children.length ? (
          <ul>{node.children.map((c) => renderNode(c, depth + 1))}</ul>
        ) : null}
      </li>
    );
  }

  return (
    <div className="org-tree" data-department={departmentId}>
      <header className="org-tree__head">
        <div>
          <h3>
            {rtl ? "ساختار سلسله‌مراتبی" : "Hierarchy"} — {departmentName}
          </h3>
          <p>
            {rtl
              ? "دسترسی و اشتراک فایل بر اساس سطوح بالا/پایین این درخت اعمال می‌شود."
              : "File access and sharing follow this tree (managers see below; shares cascade to subtree)."}
          </p>
        </div>
        <div className="org-tree__head-actions">
          <button type="button" className="org-tree__btn" disabled={busy} onClick={addRoot}>
            {rtl ? "+ سطح ریشه" : "+ Root level"}
          </button>
          <button
            type="button"
            className="org-tree__btn org-tree__btn--primary"
            disabled={busy}
            onClick={() => void save()}
          >
            {rtl ? "ذخیره ساختار" : "Save hierarchy"}
          </button>
        </div>
      </header>

      <div className="org-tree__layout">
        <div className="org-tree__panel">
          {!forest.length ? (
            <p className="org-tree__empty">
              {rtl
                ? "هنوز گره‌ای تعریف نشده. یک سطح ریشه اضافه کنید."
                : "No nodes yet. Add a root level."}
            </p>
          ) : (
            <ul className="org-tree__list">
              {forest.map((n) => renderNode(n, 0))}
            </ul>
          )}
        </div>

        <div className="org-tree__editor">
          {!selected ? (
            <p className="org-tree__empty">
              {rtl ? "یک گره را از درخت انتخاب کنید." : "Select a node from the tree."}
            </p>
          ) : (
            <>
              <label className="org-tree__field">
                <span>{rtl ? "نام سطح" : "Level name"}</span>
                <input
                  value={selected.name}
                  onChange={(e) => updateSelected({ name: e.target.value })}
                />
              </label>
              <label className="org-tree__field">
                <span>{rtl ? "عنوان / سمت" : "Title / position"}</span>
                <input
                  value={selected.title || ""}
                  onChange={(e) => updateSelected({ title: e.target.value })}
                  placeholder={rtl ? "مثلاً مدیر کل" : "e.g. Director"}
                />
              </label>
              <label className="org-tree__field">
                <span>{rtl ? "سطح والد" : "Parent level"}</span>
                <select
                  value={selected.parentId || ""}
                  onChange={(e) =>
                    updateSelected({
                      parentId: e.target.value || null,
                    })
                  }
                >
                  <option value="">{rtl ? "— ریشه —" : "— Root —"}</option>
                  {draft
                    .filter((n) => n.id !== selected.id)
                    .map((n) => (
                      <option key={n.id} value={n.id}>
                        {n.name}
                      </option>
                    ))}
                </select>
              </label>
              <label className="org-tree__field">
                <span>
                  {rtl
                    ? "اعضای این سطح (دسترسی فایل)"
                    : "Members at this level (file access)"}
                </span>
                <select
                  multiple
                  size={Math.min(8, Math.max(4, activeAgents.length))}
                  value={selected.memberIds || []}
                  onChange={(e) =>
                    updateSelected({
                      memberIds: Array.from(e.target.selectedOptions).map(
                        (o) => o.value,
                      ),
                    })
                  }
                >
                  {activeAgents.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({a.id})
                    </option>
                  ))}
                </select>
              </label>
              <div className="org-tree__editor-actions">
                <button
                  type="button"
                  className="org-tree__btn"
                  disabled={busy}
                  onClick={() => addChild(selected.id)}
                >
                  {rtl ? "+ زیرسطح" : "+ Child level"}
                </button>
                <button
                  type="button"
                  className="org-tree__btn org-tree__btn--danger"
                  disabled={busy}
                  onClick={() => removeNode(selected.id)}
                >
                  {rtl ? "حذف سطح" : "Delete level"}
                </button>
              </div>
            </>
          )}
          {msg ? <p className="org-tree__msg">{msg}</p> : null}
        </div>
      </div>
    </div>
  );
}
