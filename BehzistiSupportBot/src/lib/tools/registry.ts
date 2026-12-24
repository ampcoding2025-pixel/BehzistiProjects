export type ToolRisk = "read" | "write" | "external" | "dangerous";

export type ToolContract = {
  name: string;
  purpose: string;
  risk: ToolRisk;
  /** Requires human approval before execution */
  requiresApproval: boolean;
  timeoutMs: number;
  allowedRoles: Array<"system" | "orchestrator" | "admin" | "agent">;
  inputSchema: Record<string, { type: string; required?: boolean; description: string }>;
};

/** Allowlisted model-callable tools only — no DB/shell/internet. */
export const TOOL_REGISTRY: Record<string, ToolContract> = {
  knowledge_lookup: {
    name: "knowledge_lookup",
    purpose: "Read-only retrieval over published organizational knowledge",
    risk: "read",
    requiresApproval: false,
    timeoutMs: 8000,
    allowedRoles: ["system", "orchestrator", "admin", "agent"],
    inputSchema: {
      query: { type: "string", required: true, description: "Persian/English search query" },
      appId: { type: "string", required: false, description: "App scope" },
      categoryIds: { type: "string[]", required: false, description: "Category ACL" },
      topK: { type: "number", required: false, description: "Max chunks (1-12)" },
      uploadVisibility: {
        type: "object",
        required: false,
        description: "Upload share/hierarchy ACL principal (server-injected)",
      },
    },
  },
  stats_query: {
    name: "stats_query",
    purpose: "Read-only approved management statistics from the catalog",
    risk: "read",
    requiresApproval: false,
    timeoutMs: 8000,
    allowedRoles: ["system", "orchestrator", "admin", "agent"],
    inputSchema: {
      statId: {
        type: "string",
        required: true,
        description: "Catalog id e.g. sessions.active",
      },
    },
  },
  calc_formula: {
    name: "calc_formula",
    purpose: "Deterministic sum/rate/percent with formula provenance (no LLM math)",
    risk: "read",
    requiresApproval: false,
    timeoutMs: 3000,
    allowedRoles: ["system", "orchestrator", "admin", "agent"],
    inputSchema: {
      op: {
        type: "string",
        required: true,
        description: "sum | avg | rate | percent",
      },
      values: {
        type: "number[]",
        required: true,
        description: "Numeric inputs",
      },
      denominator: {
        type: "number",
        required: false,
        description: "Required for rate/percent",
      },
    },
  },
};

export function getToolContract(name: string): ToolContract | null {
  return TOOL_REGISTRY[name] || null;
}

export function listToolContracts(): ToolContract[] {
  return Object.values(TOOL_REGISTRY);
}
