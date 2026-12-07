import { readFileSync } from "fs";
import path from "path";
import type { Department, DepartmentOrgNode } from "@/lib/types";

export const BEHZISTI_ORG_DEPT_ID = "dept-org";

const TYPE_TITLE_FA: Record<string, string> = {
  ORGANIZATION: "سازمان",
  GENERAL_DEPT: "اداره کل",
  DEPUTY: "معاونت",
  DEPARTMENT: "اداره",
  SECRETARIAT: "دبیرخانه",
  OFFICE: "دفتر",
  GROUP: "گروه",
  CENTER: "مرکز",
  UNIT: "واحد",
  POSITION: "سمت",
};

type RawOrgRow = {
  id: string;
  parentId: string | null;
  code?: string;
  name: string;
  type?: string;
  level?: number;
};

let cachedTree: DepartmentOrgNode[] | null = null;

function loadRawRows(): RawOrgRow[] {
  const file = path.join(process.cwd(), "data", "org", "behzisti-org-tree.json");
  const raw = readFileSync(file, "utf8");
  const parsed = JSON.parse(raw) as RawOrgRow[];
  return Array.isArray(parsed) ? parsed : [];
}

/** Full Behzisti org hierarchy as DepartmentOrgNode[] (canonical codes as ids). */
export function getBehzistiOrgTree(): DepartmentOrgNode[] {
  if (cachedTree) return cachedTree;
  const rows = loadRawRows();
  cachedTree = rows.map((row, index) => ({
    id: row.id,
    parentId: row.parentId,
    name: row.name,
    title: row.type ? TYPE_TITLE_FA[row.type] || row.type : undefined,
    kind: row.type || undefined,
    memberIds: [],
    sortOrder:
      typeof row.level === "number" ? row.level * 1000 + index : index,
  }));
  return cachedTree;
}

export function buildBehzistiOrgDepartment(
  existing?: Department | null,
): Department {
  const tree = getBehzistiOrgTree();
  // Preserve member assignments already on nodes when re-syncing structure
  const prevById = new Map(
    (existing?.orgTree || []).map((n) => [n.id, n] as const),
  );
  const mergedTree = tree.map((n) => {
    const prev = prevById.get(n.id);
    return {
      ...n,
      kind: n.kind || prev?.kind,
      memberIds: prev?.memberIds?.length ? [...prev.memberIds] : [],
    };
  });
  return {
    id: BEHZISTI_ORG_DEPT_ID,
    name: "ریاست سازمان (ساختار سازمانی)",
    description:
      "سلسله‌مراتب رسمی سازمان بهزیستی کشور — مبنای سطح حوزه برای دسترسی اسناد و RAG",
    aiEnabled: true,
    memberIds: existing?.memberIds || [],
    orgTree: mergedTree,
  };
}
