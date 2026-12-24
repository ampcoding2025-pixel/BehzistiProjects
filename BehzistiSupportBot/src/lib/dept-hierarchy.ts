import type { Department, DepartmentOrgNode, KnowledgeShareTarget } from "@/lib/types";

function norm(value?: string | null): string {
  return (value || "").trim().toLowerCase();
}

export function listOrgNodes(dept?: Department | null): DepartmentOrgNode[] {
  return [...(dept?.orgTree || [])].sort(
    (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.name.localeCompare(b.name),
  );
}

export function getOrgNode(
  dept: Department | null | undefined,
  nodeId: string,
): DepartmentOrgNode | null {
  return listOrgNodes(dept).find((n) => n.id === nodeId) || null;
}

/** Children of a node (direct). */
export function getChildNodes(
  dept: Department | null | undefined,
  parentId: string | null,
): DepartmentOrgNode[] {
  return listOrgNodes(dept).filter((n) => (n.parentId || null) === parentId);
}

/** All ancestor node ids from parent up to root. */
export function getAncestorNodeIds(
  dept: Department | null | undefined,
  nodeId: string,
): string[] {
  const byId = new Map(listOrgNodes(dept).map((n) => [n.id, n]));
  const out: string[] = [];
  let cur = byId.get(nodeId);
  const guard = new Set<string>();
  while (cur?.parentId) {
    if (guard.has(cur.parentId)) break;
    guard.add(cur.parentId);
    out.push(cur.parentId);
    cur = byId.get(cur.parentId);
  }
  return out;
}

/** All descendant node ids (deep). */
export function getDescendantNodeIds(
  dept: Department | null | undefined,
  nodeId: string,
): string[] {
  const childrenByParent = new Map<string | null, DepartmentOrgNode[]>();
  for (const n of listOrgNodes(dept)) {
    const key = n.parentId || null;
    const list = childrenByParent.get(key) || [];
    list.push(n);
    childrenByParent.set(key, list);
  }
  const out: string[] = [];
  const stack = [...(childrenByParent.get(nodeId) || [])];
  while (stack.length) {
    const n = stack.pop()!;
    out.push(n.id);
    stack.push(...(childrenByParent.get(n.id) || []));
  }
  return out;
}

/** Nodes where the user is listed as a member. */
export function getUserOrgNodes(
  dept: Department | null | undefined,
  userKeys: string[],
): DepartmentOrgNode[] {
  const keys = new Set(userKeys.map(norm).filter(Boolean));
  if (!keys.size) return [];
  return listOrgNodes(dept).filter((n) =>
    (n.memberIds || []).some((id) => keys.has(norm(id))),
  );
}

/**
 * Node ids the user can "see" for hierarchy access:
 * - their own nodes
 * - all descendants (managers see below)
 * - all ancestors (optional upward awareness for reporting line)
 */
export function getVisibleOrgNodeIdsForUser(
  dept: Department | null | undefined,
  userKeys: string[],
  opts?: { includeAncestors?: boolean },
): Set<string> {
  const mine = getUserOrgNodes(dept, userKeys);
  const visible = new Set<string>();
  for (const n of mine) {
    visible.add(n.id);
    for (const d of getDescendantNodeIds(dept, n.id)) visible.add(d);
    if (opts?.includeAncestors !== false) {
      for (const a of getAncestorNodeIds(dept, n.id)) visible.add(a);
    }
  }
  return visible;
}

/**
 * Does this share grant access to the given user within department hierarchy?
 */
export function orgShareGrantsAccess(
  share: KnowledgeShareTarget,
  dept: Department | null | undefined,
  userKeys: string[],
): boolean {
  if (share.type !== "org_node" || !dept) return false;
  const cascade = share.cascade || "subtree";
  const userNodes = getUserOrgNodes(dept, userKeys);
  if (!userNodes.length) return false;

  const targetId = share.id;
  if (cascade === "node") {
    return userNodes.some((n) => n.id === targetId);
  }

  if (cascade === "ancestors") {
    // Target node members + ancestors of target
    const allowed = new Set([
      targetId,
      ...getAncestorNodeIds(dept, targetId),
    ]);
    return userNodes.some((n) => allowed.has(n.id));
  }

  // subtree (default): target node + all descendants can access
  const allowed = new Set([
    targetId,
    ...getDescendantNodeIds(dept, targetId),
  ]);
  // Managers above the target also see (ancestors of target)
  for (const a of getAncestorNodeIds(dept, targetId)) allowed.add(a);
  return userNodes.some((n) => allowed.has(n.id));
}

/**
 * Department-level share: everyone in the department tree (or flat memberIds).
 * Hierarchy-aware: user must be in orgTree OR legacy memberIds.
 */
export function departmentShareGrantsAccess(
  departmentId: string,
  dept: Department | null | undefined,
  userKeys: string[],
): boolean {
  if (!dept || dept.id !== departmentId) return false;
  const keys = new Set(userKeys.map(norm).filter(Boolean));
  if ((dept.memberIds || []).some((id) => keys.has(norm(id)))) return true;
  return getUserOrgNodes(dept, userKeys).length > 0;
}

export function buildOrgTreeForest(
  nodes: DepartmentOrgNode[],
): Array<DepartmentOrgNode & { children: ReturnType<typeof buildOrgTreeForest> }> {
  type T = DepartmentOrgNode & { children: T[] };
  const map = new Map<string, T>();
  for (const n of nodes) {
    map.set(n.id, { ...n, children: [] });
  }
  const roots: T[] = [];
  for (const n of map.values()) {
    if (n.parentId && map.has(n.parentId)) {
      map.get(n.parentId)!.children.push(n);
    } else {
      roots.push(n);
    }
  }
  const sortRec = (list: T[]) => {
    list.sort(
      (a, b) =>
        (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.name.localeCompare(b.name),
    );
    for (const c of list) sortRec(c.children);
  };
  sortRec(roots);
  return roots;
}
