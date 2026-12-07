"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { DepartmentOrgNode } from "@/lib/types";
import { buildOrgTreeForest, getAncestorNodeIds } from "@/lib/dept-hierarchy";
import "./org-chart.css";

export type OrgChartNode = DepartmentOrgNode & {
  children?: OrgChartNode[];
};

type Props = {
  nodes: DepartmentOrgNode[];
  /** Selected / granted node ids */
  selectedIds?: string[];
  /** Highlight this node (e.g. from search) */
  focusId?: string | null;
  rtl?: boolean;
  onToggleSelect?: (node: DepartmentOrgNode) => void;
  onFocusChange?: (nodeId: string | null) => void;
};

function kindTone(kind?: string): string {
  const k = (kind || "").toUpperCase();
  if (k === "ORGANIZATION") return "org";
  if (k === "GENERAL_DEPT") return "gen";
  if (k === "DEPUTY") return "deputy";
  if (k === "DEPARTMENT") return "dept";
  if (k === "OFFICE") return "office";
  if (k === "GROUP") return "group";
  if (k === "CENTER") return "center";
  if (k === "SECRETARIAT") return "secret";
  if (k === "UNIT") return "unit";
  if (k === "POSITION") return "pos";
  return "default";
}

export function OrgChart({
  nodes,
  selectedIds = [],
  focusId = null,
  rtl = true,
  onToggleSelect,
  onFocusChange,
}: Props) {
  const forest = useMemo(
    () => buildOrgTreeForest(nodes) as OrgChartNode[],
    [nodes],
  );
  const selected = useMemo(() => new Set(selectedIds), [selectedIds]);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [zoom, setZoom] = useState(0.85);
  const focusRef = useRef<HTMLButtonElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);

  // Root expanded by default
  useEffect(() => {
    const roots = new Set(forest.map((n) => n.id));
    setExpanded(roots);
  }, [forest]);

  // When focusId arrives (from search), expand ancestors and scroll into view
  useEffect(() => {
    if (!focusId) return;
    const fakeDept = { id: "_", name: "_", orgTree: nodes };
    const ancestors = getAncestorNodeIds(fakeDept, focusId);
    setExpanded((prev) => {
      const next = new Set(prev);
      for (const a of ancestors) next.add(a);
      next.add(focusId);
      return next;
    });
    window.setTimeout(() => {
      focusRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "center",
        inline: "center",
      });
    }, 60);
  }, [focusId, nodes]);

  function toggleExpand(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function onNodeClick(node: OrgChartNode) {
    onToggleSelect?.(node);
    onFocusChange?.(node.id);
    if ((node.children || []).length) {
      setExpanded((prev) => new Set(prev).add(node.id));
    }
  }

  function renderBranch(list: OrgChartNode[]): ReactNode {
    if (!list.length) return null;
    return (
      <ul className="org-chart__level" role="group">
        {list.map((node) => {
          const kids = node.children || [];
          const open = expanded.has(node.id);
          const isSelected = selected.has(node.id);
          const isFocus = focusId === node.id;
          const tone = kindTone(node.kind || node.title);
          return (
            <li key={node.id} className="org-chart__item">
              <div className="org-chart__node-wrap">
                <button
                  type="button"
                  ref={isFocus ? focusRef : undefined}
                  className={[
                    "org-chart__node",
                    `org-chart__node--${tone}`,
                    isSelected ? "is-selected" : "",
                    isFocus ? "is-focus" : "",
                    kids.length ? "has-children" : "",
                    open ? "is-open" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  onClick={() => onNodeClick(node)}
                  title={
                    rtl
                      ? "کلیک: اعطای دسترسی RAG · باز شدن سطح پایین"
                      : "Click: grant RAG access · open next level"
                  }
                >
                  <span className="org-chart__node-kind" aria-hidden>
                    {node.title || node.kind || ""}
                  </span>
                  <strong className="org-chart__node-name">{node.name}</strong>
                  <span className="org-chart__node-flags">
                    {isSelected ? (
                      <span className="org-chart__badge is-grant">
                        {rtl ? "دسترسی" : "Granted"}
                      </span>
                    ) : null}
                    {kids.length ? (
                      <span className="org-chart__badge is-kids">
                        {open
                          ? rtl
                            ? "باز"
                            : "Open"
                          : rtl
                            ? `${kids.length} زیرمجموعه`
                            : `${kids.length} below`}
                      </span>
                    ) : null}
                  </span>
                </button>
                {kids.length ? (
                  <button
                    type="button"
                    className="org-chart__expand-btn"
                    aria-expanded={open}
                    onClick={() => toggleExpand(node.id)}
                  >
                    {open ? "▴" : "▾"}
                  </button>
                ) : null}
              </div>
              {kids.length && open ? (
                <div className="org-chart__children">{renderBranch(kids)}</div>
              ) : null}
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <div className="org-chart" dir={rtl ? "rtl" : "ltr"}>
      <div className="org-chart__toolbar">
        <div className="org-chart__legend" aria-hidden>
          <span className="org-chart__swatch">
            <i className="org-chart__swatch-shape is-org" />
            سازمان
          </span>
          <span className="org-chart__swatch">
            <i className="org-chart__swatch-shape is-gen" />
            اداره کل
          </span>
          <span className="org-chart__swatch">
            <i className="org-chart__swatch-shape is-deputy" />
            معاونت
          </span>
          <span className="org-chart__swatch">
            <i className="org-chart__swatch-shape is-office" />
            دفتر
          </span>
          <span className="org-chart__swatch">
            <i className="org-chart__swatch-shape is-center" />
            مرکز
          </span>
          <span className="org-chart__swatch">
            <i className="org-chart__swatch-shape is-dept" />
            اداره
          </span>
          <span className="org-chart__swatch">
            <i className="org-chart__swatch-shape is-group" />
            گروه
          </span>
          <span className="org-chart__swatch">
            <i className="org-chart__swatch-shape is-secret" />
            دبیرخانه
          </span>
        </div>
        <div className="org-chart__zoom">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.45, z - 0.1))}
            aria-label="zoom out"
          >
            −
          </button>
          <span>{Math.round(zoom * 100)}%</span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(1.4, z + 0.1))}
            aria-label="zoom in"
          >
            +
          </button>
          <button
            type="button"
            onClick={() => {
              setExpanded(new Set(forest.map((n) => n.id)));
              setZoom(0.85);
            }}
          >
            {rtl ? "ریشه" : "Root"}
          </button>
        </div>
      </div>

      <div className="org-chart__viewport" ref={viewportRef}>
        <div
          className="org-chart__canvas"
          style={{ transform: `scale(${zoom})` }}
        >
          {!forest.length ? (
            <p className="org-chart__empty">
              {rtl ? "درخت سازمانی خالی است" : "Org tree is empty"}
            </p>
          ) : (
            <div className="org-chart__tree">{renderBranch(forest)}</div>
          )}
        </div>
      </div>
    </div>
  );
}
