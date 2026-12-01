export type PeriodKey = "1m" | "30d" | "90d" | "ytd" | "all";

export type KpiFeasibility = "feasible" | "needs_rules" | "unavailable" | "illustrative";
export type KpiTone = "neutral" | "positive" | "warning" | "critical";

export type ExecutiveKpi = {
  id: string;
  label: string;
  value: number | null;
  unit?: "count" | "percent" | "days";
  /** Relative % change: 100*(curr-prior)/|prior| — NOT percentage points */
  deltaPercent?: number | null;
  deltaRelativePercent?: number | null;
  /** Absolute change (percentage points when unit=percent) */
  deltaPercentagePoints?: number | null;
  deltaKind?: string;
  numerator?: number | null;
  denominator?: number | null;
  observation?: Record<string, unknown>;
  tone?: KpiTone;
  hint?: string;
  feasibility?: KpiFeasibility;
  priorValue?: number | null;
  higherIsBetter?: boolean | null;
  target?: {
    targetValue: number;
    unit?: string;
    higherIsBetter?: boolean;
    source?: string;
  };
  gapToTarget?: number | null;
  missesTarget?: boolean;
};

export type NamedValue = {
  id?: number | null;
  name: string;
  value: number;
  share_percent?: number;
  rate_percent?: number;
  volume_share_percent?: number;
  deviationPullVsTargetPp?: number;
  measureType?: string;
  numerator?: number;
  denominator?: number;
};

export type RelatedKpiMeta = {
  id: string;
  label: string;
  unit?: string;
  value?: number | null;
  priorValue?: number | null;
  deltaPercent?: number | null;
  gapToTarget?: number | null;
  missesTarget?: boolean;
  preferredChart?: string;
  family?: string;
  isPrimary?: boolean;
  score?: number;
  whyRelated?: string[];
  tone?: string;
};

export type OverviewResponse = {
  meta: {
    source: string;
    periodLabel: string;
    from?: string | null;
    to?: string | null;
    scope: string;
    domainNote: string;
  };
  kpis: ExecutiveKpi[];
  volumeTrend: { label: string; requests: number; complaints: number }[];
};

export type D1xSeriesPoint = {
  label: string;
  eligible: number;
  with_reply: number;
  value: number | null;
};

export type SubjectDrillRow = {
  id?: number | null;
  name: string;
  eligible: number;
  with_reply: number;
  value: number | null;
  isVoiceNoise?: boolean;
};

export type ChangePoint = {
  detected: boolean;
  method?: string;
  label?: string;
  previousLabel?: string;
  meanBefore?: number;
  meanAfter?: number;
  absoluteShift?: number;
  direction?: string;
  caveat?: string;
  reason?: string;
};

export type DeepDive = {
  kpiFocus?: string;
  series?: D1xSeriesPoint[];
  changepoint?: ChangePoint;
  subjectDrill?: SubjectDrillRow[];
  worstSubjectsByReplyRate?: SubjectDrillRow[];
  bestSubjectsByReplyRate?: SubjectDrillRow[];
  voiceNoiseContrast?: SubjectDrillRow | null;
};

export type AgentTraceItem = {
  agentId: string;
  agentName: string;
  role: string;
  status: string;
  summary: string;
  findings: { id: string; type: string; title: string; detail: string; agent?: string }[];
  evidence: { id: string; kind: string; claim: string; support: string; confidence: string; agent?: string }[];
  decisionsMade?: string[];
  needsHumanApproval?: string[];
  nextAgentsSuggested?: string[];
};

export type ManagementReport = {
  whatHappened: string;
  why: string;
  evidence: string[];
  whatToDo: string[];
  expectedImpact: string;
  followUp: string;
  actionsWorked: string;
  epistemicStatus?: Record<string, string | boolean>;
  executiveSummary?: string;
  where?: string;
  contribution?: string;
  rootCause?: string;
  unknowns?: string;
  pdca?: string;
  actionDetails?: {
    id?: string;
    title?: string;
    why?: string;
    owner?: string;
    priority?: string;
    deadline?: string;
    expectedOutcome?: string;
    successMetric?: string;
    publishAsEvidenceBased?: boolean;
  }[];
  sections?: Record<string, unknown>;
};

export type InvestigateFilters = {
  regionId?: number | null;
  departmentId?: number | null;
  subjectId?: number | null;
};

export type InvestigationResponse = {
  investigationId?: string;
  kpi: ExecutiveKpi;
  relatedKpis?: RelatedKpiMeta[];
  meta: OverviewResponse["meta"] & {
    orchestrator?: string;
    investigationPlan?: string[];
    relatedKpis?: RelatedKpiMeta[];
    preferredChart?: string;
  };
  agentTrace?: AgentTraceItem[];
  managementReport?: ManagementReport;
  findings: { id: string; type: string; title: string; detail: string; agent?: string }[];
  evidence: { id: string; kind: string; claim: string; support: string; confidence: string; agent?: string }[];
  contribution: {
    region: NamedValue[];
    department: NamedValue[];
    subject: NamedValue[];
  };
  deepDive?: DeepDive | null;
  hypotheses?: {
    id: string;
    statement: string;
    status: string;
    category?: string;
    evidenceStatus?: string;
    confidence?: string;
    strength?: string;
  }[];
  caseLevelAssociation?: {
    enabled?: boolean;
    evidenceStatus?: string;
    causallyValidated?: boolean;
    delayDifferenceDays?: number | null;
    interpretation?: string;
    caveat?: string;
    voice?: { cases?: number; avgDelayDays?: number | null };
    nonVoice?: { cases?: number; avgDelayDays?: number | null };
  } | null;
  fishbone?: {
    diagramType?: string;
    effect: { label: string; detail?: string; kpiId?: string };
    categories: {
      id: string;
      label: string;
      description?: string;
      causes: {
        id: string;
        title: string;
        statement: string;
        strength?: string;
        status?: string;
        evidenceRefs?: string[];
        requiredForValidation?: string[];
        category?: string;
        departmentId?: number | null;
        departmentName?: string | null;
      }[];
    }[];
    epistemicNote?: string;
    method?: string;
  };
  recommendations?: {
    id: string;
    title: string;
    rationale: string;
    ownerHint?: string;
    successMetric?: string;
    expectedImpact?: string;
    priority?: string;
  }[];
  investigativeQuestions?: {
    id: string;
    question: string;
    answer: string;
    status: string;
  }[];
  process?: {
    enabled?: boolean;
    caveat?: string;
    byStatus?: { name: string; avgDelay: number; avgDelayDays?: number; delayedShare: number; steps: number }[];
    byDepartment?: { name: string; avgDelay: number; avgDelayDays?: number; delayedShare: number; steps: number }[];
    byPerson?: { name: string; avgDelay: number; avgDelayDays?: number; delayedShare: number; steps: number }[];
    referralShareOfDelayed?: number | null;
  };
  statistical?: {
    changepoint?: ChangePoint | null;
    concentration?: Record<string, { top3SharePercent?: number; topName?: string; topSharePercent?: number }>;
    anomalies?: { id: string; rule: string; severity: string; detail: string; title?: string }[];
    riskSignals?: string[];
  };
  evaluation?: Record<string, unknown>;
  evidenceValidation?: {
    ok: boolean;
    blocking: string[];
    warnings: string[];
    notes?: string[];
    publishAsEvidenceBased?: boolean;
  };
  contributionMeasure?: string;
  narrative: {
    mode: string;
    text: string;
    model?: string | null;
    warning?: string | null;
  };
  methodsUsed: string[];
  epistemicStatus: Record<string, string | boolean | Record<string, string>>;
};

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL?.trim() || "/intelligence-api";

function qs(period: PeriodKey): string {
  return `?period=${encodeURIComponent(period)}`;
}

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, { cache: "no-store" });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || `HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}

async function postJson<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || `HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export function fetchOverview(period: PeriodKey) {
  return getJson<OverviewResponse>(`/v1/kpis/overview${qs(period)}`);
}

export function investigateKpi(
  kpiId: string,
  period: PeriodKey,
  useLlm = true,
  filters?: InvestigateFilters,
) {
  return postJson<InvestigationResponse>("/v1/investigate", {
    kpiId,
    period,
    useLlm,
    persist: !filters?.regionId && !filters?.departmentId && !filters?.subjectId,
    ...(filters?.regionId != null ? { regionId: filters.regionId } : {}),
    ...(filters?.departmentId != null ? { departmentId: filters.departmentId } : {}),
    ...(filters?.subjectId != null ? { subjectId: filters.subjectId } : {}),
  });
}

export type AutonomousAlert = {
  kpiId: string;
  label?: string;
  value?: number | null;
  gapToTarget?: number | null;
  deltaPercent?: number | null;
  missesTarget?: boolean;
  severity: "critical" | "warning" | "info" | string;
  reasons: string[];
  recommendedAction?: string;
};

export type AutonomousScanResponse = {
  mode: string;
  summary: {
    kpisScanned: number;
    kpisWithTargets: number;
    alerts: number;
    critical: number;
    warning: number;
    investigationsLaunched: number;
  };
  alerts: AutonomousAlert[];
  investigations: {
    kpiId: string;
    severity?: string;
    investigationId?: string | null;
    findingsCount?: number;
    managementReport?: ManagementReport;
  }[];
  errors?: { kpiId: string; error: string }[];
};

export function autonomousScan(
  period: PeriodKey,
  opts?: { autoInvestigate?: boolean; maxInvestigations?: number; useLlm?: boolean },
) {
  return postJson<AutonomousScanResponse>("/v1/autonomous/scan", {
    period,
    autoInvestigate: opts?.autoInvestigate ?? false,
    maxInvestigations: opts?.maxInvestigations ?? 3,
    useLlm: opts?.useLlm ?? false,
    persist: true,
  });
}

export function createPlan(input: {
  kpiId: string;
  title: string;
  investigationId?: string;
  targetValue?: number;
  owner?: string;
  expectedResult?: string;
  status?: string;
}) {
  return postJson<{ id: string }>("/v1/pdca/plans", input);
}

export function createAction(input: {
  kpiId: string;
  title: string;
  investigationId?: string;
  planId?: string;
  owner?: string;
  dueDate?: string;
  notes?: string;
  baselineValue?: number;
}) {
  return postJson<{ id: string; baseline_value?: number; baselineValue?: number }>("/v1/pdca/actions", input);
}

export function completeAction(actionId: string, postValue?: number, notes?: string) {
  return postJson(`/v1/pdca/actions/${actionId}/complete`, {
    postValue,
    notes,
  });
}

export function listActions(kpiId?: string) {
  const q = kpiId ? `?kpiId=${encodeURIComponent(kpiId)}` : "";
  return getJson<{ items: Record<string, unknown>[] }>(`/v1/pdca/actions${q}`);
}

export function fetchHealth() {
  return getJson<{
    ok: boolean;
    didban: { ok: boolean; mode: string; detail?: string; database?: string };
    llmConfigured: boolean;
  }>("/health");
}
