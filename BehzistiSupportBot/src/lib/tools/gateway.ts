import { writeAudit } from "@/lib/audit/log";
import { getToolContract, type ToolContract } from "./registry";
import { knowledgeLookup, type KnowledgeLookupArgs } from "./knowledge-lookup";
import { computeStat } from "@/lib/stats/catalog";
import { calculate } from "@/lib/calc/engine";

export type ToolRole = "system" | "orchestrator" | "admin" | "agent";

export type ToolCallRequest = {
  name: string;
  args: Record<string, unknown>;
  role?: ToolRole;
  actorId?: string;
  actorName?: string;
};

export type ToolCallResult = {
  ok: boolean;
  name: string;
  durationMs: number;
  result?: unknown;
  error?: string;
  contract?: ToolContract;
};

const rateWindow = new Map<string, { count: number; resetAt: number }>();
const RATE_LIMIT = Number(process.env.TOOL_RATE_LIMIT_PER_MIN || 60);

function checkRate(actorKey: string): boolean {
  const now = Date.now();
  const row = rateWindow.get(actorKey);
  if (!row || now > row.resetAt) {
    rateWindow.set(actorKey, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (row.count >= RATE_LIMIT) return false;
  row.count += 1;
  return true;
}

function validateArgs(
  contract: ToolContract,
  args: Record<string, unknown>,
): string | null {
  for (const [key, schema] of Object.entries(contract.inputSchema)) {
    const val = args[key];
    if (schema.required && (val === undefined || val === null || val === "")) {
      return `missing_${key}`;
    }
    if (val === undefined || val === null) continue;
    if (schema.type === "string" && typeof val !== "string") return `type_${key}`;
    if (schema.type === "number" && typeof val !== "number") return `type_${key}`;
    if (schema.type === "string[]" && !Array.isArray(val)) return `type_${key}`;
    if (schema.type === "number[]" && !Array.isArray(val)) return `type_${key}`;
  }
  // Reject unknown keys (injection / schema abuse)
  for (const key of Object.keys(args)) {
    if (!contract.inputSchema[key]) return `unknown_${key}`;
  }
  return null;
}

async function dispatch(
  name: string,
  args: Record<string, unknown>,
): Promise<unknown> {
  if (name === "knowledge_lookup") {
    return knowledgeLookup(args as unknown as KnowledgeLookupArgs);
  }
  if (name === "stats_query") {
    return computeStat(String(args.statId || ""));
  }
  if (name === "calc_formula") {
    return calculate({
      op: String(args.op || ""),
      values: args.values,
      denominator: args.denominator,
    });
  }
  throw new Error("TOOL_NOT_IMPLEMENTED");
}

/** Allowlisted tool execution gateway — validate, rate-limit, timeout, audit. */
export async function executeTool(req: ToolCallRequest): Promise<ToolCallResult> {
  const started = Date.now();
  const contract = getToolContract(req.name);
  if (!contract) {
    return { ok: false, name: req.name, durationMs: 0, error: "TOOL_NOT_ALLOWLISTED" };
  }

  const role = req.role || "orchestrator";
  if (!contract.allowedRoles.includes(role)) {
    await writeAudit({
      action: "tool.denied",
      actorId: req.actorId,
      actorName: req.actorName,
      resourceType: "tool",
      resourceId: req.name,
      outcome: "denied",
      meta: { reason: "role" },
    }).catch(() => undefined);
    return {
      ok: false,
      name: req.name,
      durationMs: Date.now() - started,
      error: "ROLE_DENIED",
      contract,
    };
  }

  if (contract.requiresApproval) {
    return {
      ok: false,
      name: req.name,
      durationMs: Date.now() - started,
      error: "APPROVAL_REQUIRED",
      contract,
    };
  }

  const actorKey = req.actorId || req.role || "anon";
  if (!checkRate(actorKey)) {
    return {
      ok: false,
      name: req.name,
      durationMs: Date.now() - started,
      error: "RATE_LIMITED",
      contract,
    };
  }

  const invalid = validateArgs(contract, req.args || {});
  if (invalid) {
    return {
      ok: false,
      name: req.name,
      durationMs: Date.now() - started,
      error: `INVALID_ARGS:${invalid}`,
      contract,
    };
  }

  try {
    const result = await Promise.race([
      dispatch(req.name, req.args || {}),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error("TIMEOUT")), contract.timeoutMs),
      ),
    ]);
    const durationMs = Date.now() - started;
    await writeAudit({
      action: "tool.execute",
      actorId: req.actorId,
      actorName: req.actorName,
      resourceType: "tool",
      resourceId: req.name,
      outcome: "ok",
      meta: { durationMs },
    }).catch(() => undefined);
    return { ok: true, name: req.name, durationMs, result, contract };
  } catch (err) {
    const durationMs = Date.now() - started;
    const error = err instanceof Error ? err.message : "TOOL_ERROR";
    await writeAudit({
      action: "tool.execute",
      actorId: req.actorId,
      actorName: req.actorName,
      resourceType: "tool",
      resourceId: req.name,
      outcome: "error",
      meta: { error, durationMs },
    }).catch(() => undefined);
    return { ok: false, name: req.name, durationMs, error, contract };
  }
}
