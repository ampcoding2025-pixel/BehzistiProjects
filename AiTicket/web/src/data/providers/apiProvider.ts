import type { AnalyticsQueryFilters } from "@/data/filters";
import { DEFAULT_FILTERS, filtersToQuery } from "@/data/filters";
import type {
  AnalyticsDataProvider,
  AnswerIntelligenceData,
  AnswerValidityStatus,
  CategoryExplorerData,
  CategoryNode,
  DictionaryFeasibility,
  ExecutiveDashboardData,
  ExecutiveKpi,
  KpiDictionaryItem,
  KpiFeasibility,
  KpiMonitoringData,
  KpiTone,
  NamedValue,
  WorkloadUser,
  RelationKpiCatalogData,
  RelationKpiChartType,
  RelationKpiDrillData,
  RelationKpiDrillDimension,
  RelationKpiFeasibility,
  RelationKpiItem,
  RelationKpiTier,
  RequestAnalyticsData,
  TaxonomyLevel,
  TopicExplorerData,
  UserRateTrendData,
  CookieWorkflowData,
  CookieWorkflowStepState,
  UserRequestsData,
  UserWorkDistributionData,
  UserWorkloadRole,
} from "@/data/providers/types";
import { mockAnalyticsProvider } from "@/data/providers/mockProvider";

/**
 * Same-origin proxy by default (see next.config.ts rewrites) — avoids CORS on LAN.
 * Only honor absolute http(s) overrides; relative values like `/aiticket-api` are
 * unsafe via Git Bash env (MSYS rewrites `/foo` → `C:/Program Files/Git/foo`).
 */
const API_BASE = (() => {
  const raw = (process.env.NEXT_PUBLIC_API_BASE_URL ?? "").trim();
  if (/^https?:\/\//i.test(raw)) return raw.replace(/\/$/, "");
  return "/aiticket-api";
})();

function apiPath(path: string, filters?: AnalyticsQueryFilters): string {
  return `${path}${filtersToQuery(filters ?? DEFAULT_FILTERS)}`;
}

function sortKpisForExecutive(kpis: ExecutiveKpi[]): ExecutiveKpi[] {
  const order = [
    "total-requests",
    "total-complaints",
    "complaint-share",
    "d1-complaint",
    "d1-complaint-ex-voice",
    "d1-guidance",
    "voice-noise-share",
    "auto-register-deadend",
    "non-complaint",
    "answer-coverage",
  ];
  const idx = (id: string) => {
    const i = order.indexOf(id);
    return i === -1 ? 100 : i;
  };
  const rank = (f?: KpiFeasibility) =>
    f === "feasible" ? 0 : f === "needs_rules" ? 1 : f === "illustrative" ? 2 : 3;
  return [...kpis].sort((a, b) => {
    const byFeas = rank(a.feasibility) - rank(b.feasibility);
    if (byFeas !== 0) return byFeas;
    return idx(a.id) - idx(b.id);
  });
}

type ApiKpi = {
  id: string;
  label: string;
  value: number | null;
  unit?: string | null;
  deltaPercent?: number | null;
  tone?: string | null;
  hint?: string | null;
  feasibility: string;
};

type ApiMeta = {
  source: string;
  generatedAt: string;
  periodLabel: string;
  warnings?: string[] | null;
};

type ApiNamed = { name: string; value: number; id?: number | null };

type ApiVolumePoint = { label: string; requests: number; complaints: number };

type ApiExecutive = {
  meta: ApiMeta;
  ruleSetVersion: string;
  kpis: ApiKpi[];
  volumeTrend?: ApiVolumePoint[] | null;
  classDistribution: ApiNamed[];
  channelDistribution: ApiNamed[];
  topSubjects: ApiNamed[];
  topDepartments: ApiNamed[];
  answerCoverage: {
    historicalAvailablePercent: number;
    currentlyValidPercent: number | null;
    needsReviewPercent: number | null;
    validityStatus: string;
    caveat: string;
    complaintAvailablePercent?: number | null;
    guidanceAvailablePercent?: number | null;
    complaintExVoiceAvailablePercent?: number | null;
    voiceNoiseComplaintCount?: number | null;
    voiceNoiseShareOfComplaintsPercent?: number | null;
    autoRegisterComplaintCount?: number | null;
    autoRegisterComplaintCoveragePercent?: number | null;
  };
  decisionBrief?: {
    bigIdea: string;
    insights: {
      id: string;
      title: string;
      body: string;
      severity: string;
      priority: string;
    }[];
  };
};

type ApiOpenClosedTrend = { label: string; requests: number; closed: number };
type ApiWorkloadUser = {
  id?: number | null;
  name: string;
  value: number;
  avgHours?: number | null;
  avgDays?: number | null;
  totalHours?: number | null;
  finishedCount?: number | null;
  avgHoursFinished?: number | null;
};

type ApiRequests = {
  meta: ApiMeta;
  ruleSetVersion: string;
  summary: ApiKpi[];
  byClass: ApiNamed[];
  byChannel: ApiNamed[];
  byRegion: ApiNamed[];
  bySubjectGroup: ApiNamed[];
  openClosed?: ApiNamed[];
  openClosedTrend?: ApiOpenClosedTrend[];
  byWorkflowStep?: ApiNamed[];
  byFlowActor?: ApiWorkloadUser[];
  byFlowReferred?: ApiWorkloadUser[];
  byCartableUser?: ApiWorkloadUser[];
  byCallUser?: ApiWorkloadUser[];
  byCaseUser?: ApiWorkloadUser[];
};

type ApiCategoryNode = {
  id: string;
  level: string;
  name: string;
  count: number;
  growthPercent: number;
  complaintSharePercent?: number | null;
  samples?: { id: string; caption: string; className: string; status: string }[] | null;
  children?: ApiCategoryNode[] | null;
};

type ApiCategory = {
  meta: ApiMeta;
  ruleSetVersion: string;
  note: string;
  summary: ApiKpi[];
  tree: ApiCategoryNode[];
};

type ApiCoverageDimension = {
  id: string;
  name: string;
  eligible: number;
  withReply: number;
  coveragePercent: number;
};

type ApiAnswers = {
  meta: ApiMeta;
  ruleSetVersion: string;
  caveat: string;
  summary: ApiKpi[];
  coverageBreakdown: {
    totalEligible: number;
    withCitizenReply: number;
    withOperatorNoteOnly: number;
    withNoTextAnswer: number;
    currentlyValid: number | null;
    needsReview: number | null;
  };
  coverageTrend: { label: string; availablePercent: number }[];
  frequentAnswers: {
    id: string;
    topic: string;
    reuseCount: number;
    lastUsed: string;
    validity: string;
  }[];
  cases: {
    id: string;
    requestCaption: string;
    requestClass: string;
    subjectName: string;
    departmentName: string;
    requestDate: string;
    answerDate: string | null;
    answerExcerpt: string | null;
    similarityScore: number | null;
    similarCaseId: string | null;
    validity: string;
    validityNote: string;
  }[];
  coverageByDepartment?: ApiCoverageDimension[];
  coverageBySubject?: ApiCoverageDimension[];
};

function mapCoverageDimension(rows: ApiCoverageDimension[] | undefined) {
  return (rows ?? []).map((r) => ({
    id: r.id,
    name: r.name,
    eligible: Number(r.eligible),
    withReply: Number(r.withReply),
    coveragePercent: Number(r.coveragePercent),
  }));
}

async function fetchJson<T>(path: string): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 120_000);
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: controller.signal,
    });
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`API ${path} failed (${res.status}): ${body}`);
    }
    return res.json() as Promise<T>;
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new Error(`API ${path} timed out`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

function mapKpi(k: ApiKpi): ExecutiveKpi {
  return {
    id: k.id,
    label: k.label,
    value: k.value,
    unit: (k.unit as ExecutiveKpi["unit"]) ?? undefined,
    deltaPercent: k.deltaPercent ?? undefined,
    tone: (k.tone as KpiTone) ?? undefined,
    hint: k.hint ?? undefined,
    feasibility: k.feasibility as KpiFeasibility,
  };
}

function mapNamed(rows: ApiNamed[]): NamedValue[] {
  return rows.map((r) => ({
    name: r.name,
    value: Number(r.value),
    id: r.id ?? null,
  }));
}

function mapWorkload(rows: ApiWorkloadUser[] | undefined): WorkloadUser[] {
  return (rows ?? []).map((r) => ({
    id: r.id ?? null,
    name: r.name,
    value: Number(r.value),
    avgHours:
      r.avgHours != null
        ? Number(r.avgHours)
        : r.avgDays == null
          ? null
          : Number(r.avgDays),
    totalHours:
      r.totalHours != null && Number.isFinite(Number(r.totalHours))
        ? Number(r.totalHours)
        : null,
    finishedCount: r.finishedCount != null ? Number(r.finishedCount) : 0,
    avgHoursFinished:
      r.avgHoursFinished != null && Number.isFinite(Number(r.avgHoursFinished))
        ? Number(r.avgHoursFinished)
        : null,
  }));
}

function mapCategoryNode(node: ApiCategoryNode): CategoryNode {
  return {
    id: node.id,
    level: node.level as TaxonomyLevel,
    name: node.name,
    count: Number(node.count),
    growthPercent: Number(node.growthPercent ?? 0),
    complaintSharePercent: node.complaintSharePercent ?? undefined,
    samples: node.samples?.map((s) => ({
      id: s.id,
      caption: s.caption,
      className: s.className,
      status: s.status,
    })),
    children: node.children?.map(mapCategoryNode),
  };
}

export const apiAnalyticsProvider: AnalyticsDataProvider = {
  async getExecutiveDashboard(
    filters?: AnalyticsQueryFilters,
    opts?: { fresh?: boolean },
  ): Promise<ExecutiveDashboardData> {
    const base = apiPath("/api/v1/analytics/executive", filters);
    const url = opts?.fresh ? `${base}${base.includes("?") ? "&" : "?"}fresh=true` : base;
    const data = await fetchJson<ApiExecutive>(url);
    const subjects = mapNamed(data.topSubjects);
    const kpis = sortKpisForExecutive(data.kpis.map(mapKpi));
    const brief = data.decisionBrief;

    return {
      meta: {
        source: "didban",
        label: `داده زنده دیده‌بان · ruleSet ${data.ruleSetVersion}`,
        periodLabel: data.meta.periodLabel,
        generatedAt: data.meta.generatedAt,
        domainNote: "موجودیت Cookie · SubjectClass/Subject/Department — فقط‌خواندنی",
      },
      bigIdea: brief?.bigIdea,
      freshnessSeconds: 180,
      kpis,
      volumeTrend: (data.volumeTrend ?? []).map((p) => ({
        label: p.label,
        requests: Number(p.requests),
        complaints: Number(p.complaints),
      })),
      categoryDistribution: subjects.slice(0, 7),
      classDistribution: mapNamed(data.classDistribution),
      orgUnitPerformance: mapNamed(data.topDepartments),
      resolutionStatus: data.kpis
        .filter((k) => k.id === "resolved" || k.id === "unresolved")
        .map((k) => ({
          name: k.label,
          value: Number(k.value ?? 0),
        })),
      channelDistribution: mapNamed(data.channelDistribution),
      answerCoverage: {
        historicalAvailablePercent: data.answerCoverage.historicalAvailablePercent,
        currentlyValidPercent: data.answerCoverage.currentlyValidPercent,
        needsReviewPercent: data.answerCoverage.needsReviewPercent,
        validityStatus:
          data.answerCoverage.validityStatus === "unavailable"
            ? "unavailable"
            : "estimated",
        caveat: data.answerCoverage.caveat,
        complaintAvailablePercent: data.answerCoverage.complaintAvailablePercent ?? null,
        guidanceAvailablePercent: data.answerCoverage.guidanceAvailablePercent ?? null,
        complaintExVoiceAvailablePercent:
          data.answerCoverage.complaintExVoiceAvailablePercent ?? null,
        voiceNoiseComplaintCount: data.answerCoverage.voiceNoiseComplaintCount ?? null,
        voiceNoiseShareOfComplaintsPercent:
          data.answerCoverage.voiceNoiseShareOfComplaintsPercent ?? null,
        autoRegisterComplaintCount: data.answerCoverage.autoRegisterComplaintCount ?? null,
        autoRegisterComplaintCoveragePercent:
          data.answerCoverage.autoRegisterComplaintCoveragePercent ?? null,
      },
      emergingTopics: subjects.slice(0, 5).map((s, idx) => ({
        rank: idx + 1,
        topic: s.name,
        count: s.value,
        growthPercent: null,
      })),
      insights: (brief?.insights ?? []).map((i) => ({
        id: i.id,
        title: i.title,
        body: i.body,
        severity: (i.severity === "attention" || i.severity === "opportunity" || i.severity === "info"
          ? i.severity
          : "info") as "attention" | "opportunity" | "info",
        priority: i.priority,
      })),
    };
  },

  async getUserRateTrend(
    userId: number,
    role: UserWorkloadRole,
    filters?: AnalyticsQueryFilters,
  ): Promise<UserRateTrendData> {
    const base = apiPath("/api/v1/analytics/requests/user-rate-trend", filters);
    const sep = base.includes("?") ? "&" : "?";
    const data = await fetchJson<{
      meta: { periodLabel: string };
      userId: number;
      role: string;
      name: string;
      formula: string;
      points: {
        label: string;
        load: number;
        avgHours?: number | null;
        avgDays?: number | null;
        rate?: number | null;
      }[];
    }>(`${base}${sep}userId=${userId}&role=${encodeURIComponent(role)}`);
    return {
      userId: data.userId,
      role: (data.role as UserWorkloadRole) || role,
      name: data.name,
      formula: data.formula,
      periodLabel: data.meta.periodLabel,
      points: (data.points ?? []).map((p) => ({
        label: p.label,
        load: Number(p.load),
        avgHours:
          p.avgHours != null
            ? Number(p.avgHours)
            : p.avgDays == null
              ? null
              : Number(p.avgDays),
        rate: p.rate == null ? null : Number(p.rate),
      })),
    };
  },

  async getUserWorkDistribution(
    userId: number,
    role: UserWorkloadRole,
    filters?: AnalyticsQueryFilters,
  ): Promise<UserWorkDistributionData> {
    const base = apiPath("/api/v1/analytics/requests/user-work-distribution", filters);
    const sep = base.includes("?") ? "&" : "?";
    const data = await fetchJson<{
      meta: { periodLabel: string };
      userId: number;
      role: string;
      name: string;
      byState?: ApiNamed[];
      byType?: ApiNamed[];
    }>(`${base}${sep}userId=${userId}&role=${encodeURIComponent(role)}`);
    return {
      userId: data.userId,
      role: (data.role as UserWorkloadRole) || role,
      name: data.name,
      periodLabel: data.meta.periodLabel,
      byState: mapNamed(data.byState ?? []),
      byType: mapNamed(data.byType ?? []),
    };
  },

  async getUserRequests(
    userId: number,
    role: UserWorkloadRole,
    filters?: AnalyticsQueryFilters,
  ): Promise<UserRequestsData> {
    const base = apiPath("/api/v1/analytics/requests/user-requests", filters);
    const sep = base.includes("?") ? "&" : "?";
    const data = await fetchJson<{
      meta: { periodLabel: string };
      userId: number;
      role: string;
      name: string;
      items?: {
        cookieId: number;
        subject?: string;
        stepName?: string;
        hours?: number | null;
        isOpen?: boolean;
        startTime?: string | null;
        finishTime?: string | null;
      }[];
      stepHoursOpen?: ApiNamed[];
      stepHoursClosed?: ApiNamed[];
    }>(`${base}${sep}userId=${userId}&role=${encodeURIComponent(role)}`);
    return {
      userId: data.userId,
      role: (data.role as UserWorkloadRole) || role,
      name: data.name,
      periodLabel: data.meta.periodLabel,
      items: (data.items ?? []).map((i) => ({
        cookieId: Number(i.cookieId),
        subject: i.subject ?? `پرونده ${i.cookieId}`,
        stepName: i.stepName ?? "نامشخص",
        hours: i.hours == null ? null : Number(i.hours),
        isOpen: Boolean(i.isOpen),
        startTime: i.startTime ?? null,
        finishTime: i.finishTime ?? null,
      })),
      stepHoursOpen: mapNamed(data.stepHoursOpen ?? []),
      stepHoursClosed: mapNamed(data.stepHoursClosed ?? []),
    };
  },

  async getCookieWorkflow(cookieId: number): Promise<CookieWorkflowData> {
    const data = await fetchJson<{
      cookieId: number;
      subject?: string;
      subjectClassName?: string;
      isOpen?: boolean;
      currentStepName?: string | null;
      pathNote?: string;
      lifetimeHours?: number | null;
      steps?: {
        order: number;
        statusId: number;
        name?: string;
        state?: string;
        startTime?: string | null;
        finishTime?: string | null;
        hours?: number | null;
        cumulativeHours?: number | null;
      }[];
    }>(`/api/v1/analytics/requests/cookie-workflow?cookieId=${cookieId}`);
    const normalizeState = (s: string | undefined): CookieWorkflowStepState => {
      if (s === "done" || s === "current" || s === "remaining" || s === "skipped") return s;
      return "remaining";
    };
    return {
      cookieId: Number(data.cookieId),
      subject: data.subject ?? `پرونده ${cookieId}`,
      subjectClassName: data.subjectClassName ?? "نامشخص",
      isOpen: Boolean(data.isOpen),
      currentStepName: data.currentStepName ?? null,
      pathNote: data.pathNote ?? "",
      lifetimeHours: data.lifetimeHours == null ? null : Number(data.lifetimeHours),
      steps: (data.steps ?? []).map((s) => ({
        order: Number(s.order),
        statusId: Number(s.statusId),
        name: s.name ?? "نامشخص",
        state: normalizeState(s.state),
        startTime: s.startTime ?? null,
        finishTime: s.finishTime ?? null,
        hours: s.hours == null ? null : Number(s.hours),
        cumulativeHours: s.cumulativeHours == null ? null : Number(s.cumulativeHours),
      })),
    };
  },

  async getRequestAnalytics(filters?: AnalyticsQueryFilters): Promise<RequestAnalyticsData> {
    const data = await fetchJson<ApiRequests>(apiPath("/api/v1/analytics/requests", filters));
    const openClosed = mapNamed(data.openClosed ?? []);
    return {
      meta: {
        source: "didban",
        label: `تحلیل درخواست زنده · ${data.ruleSetVersion}`,
        periodLabel: data.meta.periodLabel,
      },
      summary: data.summary.map(mapKpi),
      byClass: mapNamed(data.byClass),
      bySubjectGroup: mapNamed(data.bySubjectGroup),
      byChannel: mapNamed(data.byChannel),
      byRegion: mapNamed(data.byRegion),
      openClosed:
        openClosed.length > 0
          ? openClosed
          : [
              { name: "باز", value: 0 },
              { name: "بسته‌شده", value: 0 },
            ],
      openClosedTrend: (data.openClosedTrend ?? []).map((p) => ({
        label: p.label,
        requests: Number(p.requests),
        closed: Number(p.closed),
      })),
      periodComparison: data.byClass.map((row) => ({
        label: row.name,
        current: Number(row.value),
        previous: Number(row.value),
      })),
      byWorkflowStep: mapNamed(data.byWorkflowStep ?? []),
      byFlowActor: mapWorkload(data.byFlowActor),
      byFlowReferred: mapWorkload(data.byFlowReferred),
      byCartableUser: mapWorkload(data.byCartableUser),
      byCallUser: mapWorkload(data.byCallUser),
      byCaseUser: mapWorkload(data.byCaseUser),
      repeatedCandidates: [
        {
          id: "live-proxy",
          subject: "تشخیص تکرار متنی هنوز در API نیست",
          count: 0,
          method: "pending",
          note: "ReferringCookieId ضعیف است؛ شباهت در فاز بعد",
        },
      ],
    };
  },

  async getCategoryExplorer(filters?: AnalyticsQueryFilters): Promise<CategoryExplorerData> {
    const data = await fetchJson<ApiCategory>(
      apiPath("/api/v1/analytics/categories/tree", filters),
    );
    return {
      meta: {
        source: "didban",
        label: `کاوش دسته‌بندی زنده · ${data.ruleSetVersion}`,
        periodLabel: data.meta.periodLabel,
        note: data.note,
      },
      summary: data.summary.map(mapKpi),
      tree: data.tree.map(mapCategoryNode),
    };
  },

  async getAnswerIntelligence(filters?: AnalyticsQueryFilters): Promise<AnswerIntelligenceData> {
    const data = await fetchJson<ApiAnswers>(
      apiPath("/api/v1/knowledge/answers/summary", filters),
    );
    return {
      meta: {
        source: "didban",
        label: `هوش پاسخ تاریخی زنده · ${data.ruleSetVersion}`,
        periodLabel: data.meta.periodLabel,
        caveat: data.caveat,
      },
      summary: data.summary.map(mapKpi),
      coverageBreakdown: {
        totalEligible: Number(data.coverageBreakdown.totalEligible),
        withCitizenReply: Number(data.coverageBreakdown.withCitizenReply),
        withOperatorNoteOnly: Number(data.coverageBreakdown.withOperatorNoteOnly),
        withNoTextAnswer: Number(data.coverageBreakdown.withNoTextAnswer),
        currentlyValid: data.coverageBreakdown.currentlyValid,
        needsReview: data.coverageBreakdown.needsReview,
      },
      coverageTrend: data.coverageTrend.map((t) => ({
        label: t.label,
        availablePercent: Number(t.availablePercent),
      })),
      frequentAnswers: data.frequentAnswers.map((f) => ({
        id: f.id,
        topic: f.topic,
        reuseCount: Number(f.reuseCount),
        lastUsed: f.lastUsed,
        validity: f.validity as AnswerValidityStatus,
      })),
      cases: data.cases.map((c) => ({
        id: c.id,
        requestCaption: c.requestCaption,
        requestClass: c.requestClass,
        subjectName: c.subjectName,
        departmentName: c.departmentName,
        requestDate: c.requestDate,
        answerDate: c.answerDate,
        answerExcerpt: c.answerExcerpt,
        similarityScore: c.similarityScore,
        similarCaseId: c.similarCaseId,
        validity: c.validity as AnswerValidityStatus,
        validityNote: c.validityNote,
      })),
      coverageByDepartment: mapCoverageDimension(data.coverageByDepartment),
      coverageBySubject: mapCoverageDimension(data.coverageBySubject),
    };
  },

  async getTopicExplorer(filters?: AnalyticsQueryFilters): Promise<TopicExplorerData> {
    const data = await fetchJson<{
      meta: ApiMeta;
      ruleSetVersion: string;
      method: string;
      caveat: string;
      summary: ApiKpi[];
      clusters: {
        id: string;
        name: string;
        size: number;
        sharePercent: number;
        growthPercent: number | null;
        coherence: number | null;
        method: string;
        keywords: string[];
        linkedSubjectNames: string[];
        evolution: { label: string; count: number }[];
        samples: { id: string; caption: string; className: string }[];
      }[];
      relations: { source: string; target: string; weight: number; reason: string }[];
    }>(apiPath("/api/v1/analytics/topics", filters));

    return {
      meta: {
        source: "didban",
        label: `کاوش موضوع · ${data.method} · ${data.ruleSetVersion}`,
        periodLabel: data.meta.periodLabel,
        modelStatus: "taxonomy_baseline",
        caveat: data.caveat,
      },
      summary: data.summary.map(mapKpi),
      clusters: data.clusters.map((c) => ({
        id: c.id,
        name: c.name,
        size: Number(c.size),
        sharePercent: Number(c.sharePercent),
        growthPercent: c.growthPercent == null ? null : Number(c.growthPercent),
        coherence: Number(c.coherence ?? 0),
        method: c.method,
        keywords: c.keywords ?? [],
        linkedSubjectNames: c.linkedSubjectNames ?? [],
        evolution: (c.evolution ?? []).map((e) => ({
          label: e.label,
          count: Number(e.count),
        })),
        samples: (c.samples ?? []).map((s) => ({
          id: s.id,
          caption: s.caption,
          className: s.className,
        })),
      })),
      relations: (data.relations ?? []).map((r) => ({
        source: r.source,
        target: r.target,
        weight: Number(r.weight),
        reason: r.reason,
      })),
    };
  },

  async getKpiMonitoring(filters?: AnalyticsQueryFilters): Promise<KpiMonitoringData> {
    const catalog = await mockAnalyticsProvider.getKpiMonitoring(filters);
    const live = await fetchJson<{
      meta: ApiMeta;
      ruleSetVersion: string;
      values: {
        code: string;
        feasibility: string;
        value: number | null;
        unit: string;
        computedAt: string;
      }[];
    }>(apiPath("/api/v1/kpis/values", filters));

    const byCode = new Map(
      live.values.map((v) => [v.code.trim().toUpperCase(), v] as const),
    );

    const items: KpiDictionaryItem[] = catalog.items.map((item) => {
      const hit = byCode.get(item.code.toUpperCase());
      if (!hit) {
        return {
          ...item,
          latestValue: null,
          trend: [],
        };
      }

      const unit =
        hit.unit === "percent" || hit.unit === "days" || hit.unit === "ratio"
          ? hit.unit
          : item.unit;

      const feasibility = (
        ["feasible", "needs_rules", "weak_proxy", "unavailable", "planned_m2"].includes(
          hit.feasibility,
        )
          ? hit.feasibility
          : item.feasibility
      ) as DictionaryFeasibility;

      return {
        ...item,
        feasibility,
        latestValue: hit.value,
        unit,
        trend:
          hit.value == null
            ? []
            : [{ label: live.meta.periodLabel || "جاری", value: Number(hit.value) }],
      };
    });

    const counts: Record<DictionaryFeasibility, number> = {
      feasible: 0,
      needs_rules: 0,
      weak_proxy: 0,
      unavailable: 0,
      planned_m2: 0,
    };
    for (const item of items) {
      counts[item.feasibility] += 1;
    }

    const liveCodes = live.values.map((v) => v.code).join("، ");

    return {
      meta: {
        source: "didban",
        label: `پایش شاخص‌ها · داده زنده (${live.ruleSetVersion})`,
        periodLabel: live.meta.periodLabel,
        note: `مقادیر زنده برای ${liveCodes}. سایر کدهای کاتالوگ فقط تعریف/امکان‌سنجی دارند و عدد Mock نمایش داده نمی‌شود.`,
      },
      counts,
      items,
    };
  },

  async getRelationKpiCatalog(filters?: AnalyticsQueryFilters): Promise<RelationKpiCatalogData> {
    const data = await fetchJson<{
      meta: ApiMeta;
      ruleSetVersion: string;
      counts: {
        feasible: number;
        needsRules: number;
        weakProxy: number;
        empty: number;
        audit: number;
      };
      items: {
        id: string;
        rank: number | null;
        tier: string;
        tableGroup: string;
        name: string;
        definition: string;
        formula: string;
        tables: string;
        feasibility: string;
        value: number | null;
        unit: string;
        emptyBlocker: string | null;
        note: string | null;
        breakdown: { name: string; value: number }[] | null;
        chartType: string;
        series: { label: string; value: number }[] | null;
        drillDimensions: string[] | null;
      }[];
    }>(apiPath("/api/v1/kpis/catalog", filters));

    const mapFeasibility = (f: string): RelationKpiFeasibility => {
      if (f === "needs_rules" || f === "weak_proxy" || f === "empty" || f === "audit") return f;
      return "feasible";
    };

    const mapTier = (t: string): RelationKpiTier => {
      if (t === "tier2" || t === "tier3" || t === "tier4" || t === "tier5") return t;
      return "tier1";
    };

    const mapChart = (t: string): RelationKpiChartType => {
      if (t === "line" || t === "hbar" || t === "gauge" || t === "pie" || t === "none") return t;
      return "gauge";
    };

    const mapDim = (d: string): RelationKpiDrillDimension | null => {
      if (
        d === "department" ||
        d === "region" ||
        d === "channel" ||
        d === "subjectClass" ||
        d === "subject"
      ) {
        return d;
      }
      return null;
    };

    const items: RelationKpiItem[] = data.items.map((i) => ({
      id: i.id,
      rank: i.rank,
      tier: mapTier(i.tier),
      tableGroup: i.tableGroup,
      name: i.name,
      definition: i.definition,
      formula: i.formula,
      tables: i.tables,
      feasibility: mapFeasibility(i.feasibility),
      value: i.value,
      unit:
        i.unit === "percent" || i.unit === "days" || i.unit === "ratio" ? i.unit : "count",
      emptyBlocker: i.emptyBlocker,
      note: i.note,
      breakdown: i.breakdown?.map((b) => ({ name: b.name, value: Number(b.value) })) ?? null,
      chartType: mapChart(i.chartType ?? "none"),
      series: i.series?.map((s) => ({ label: s.label, value: Number(s.value) })) ?? null,
      drillDimensions: (i.drillDimensions ?? [])
        .map(mapDim)
        .filter((d): d is RelationKpiDrillDimension => d != null),
    }));

    return {
      meta: {
        source: "didban",
        label: `کاتالوگ کامل شاخص‌ها · اندازه‌گیری زنده (${data.ruleSetVersion})`,
        periodLabel: data.meta.periodLabel,
        note:
          data.meta.warnings?.join(" ") ??
          "شاخص‌های با منبع خالی به‌صورت «قابل محاسبه نیست» نمایش داده می‌شوند.",
        ruleSetVersion: data.ruleSetVersion,
      },
      counts: {
        feasible: data.counts.feasible,
        needs_rules: data.counts.needsRules,
        weak_proxy: data.counts.weakProxy,
        empty: data.counts.empty,
        audit: data.counts.audit,
      },
      items,
    };
  },

  async getRelationKpiDrill(
    code: string,
    dimension: RelationKpiDrillDimension,
    filters?: AnalyticsQueryFilters,
    parent?: { dimension: RelationKpiDrillDimension; key: string } | null,
  ): Promise<RelationKpiDrillData> {
    const base = apiPath(`/api/v1/kpis/catalog/${encodeURIComponent(code)}/drill`, filters);
    const params = new URLSearchParams();
    params.set("dimension", dimension);
    if (parent?.dimension) params.set("parentDimension", parent.dimension);
    if (parent?.key) params.set("parentKey", parent.key);
    const join = base.includes("?") ? "&" : "?";
    const data = await fetchJson<{
      meta: ApiMeta;
      code: string;
      dimension: string;
      dimensionLabel: string;
      metricLabel: string;
      unit: string;
      canDrillFurther: boolean;
      nextDimension: string | null;
      points: { key: string; name: string; value: number; secondaryValue?: number | null }[];
    }>(`${base}${join}${params.toString()}`);

    const mapDim = (d: string | null): RelationKpiDrillDimension | null => {
      if (
        d === "department" ||
        d === "region" ||
        d === "channel" ||
        d === "subjectClass" ||
        d === "subject"
      ) {
        return d;
      }
      return null;
    };

    return {
      code: data.code,
      dimension: mapDim(data.dimension) ?? dimension,
      dimensionLabel: data.dimensionLabel,
      metricLabel: data.metricLabel,
      unit:
        data.unit === "percent" || data.unit === "days" || data.unit === "ratio"
          ? data.unit
          : "count",
      canDrillFurther: data.canDrillFurther,
      nextDimension: mapDim(data.nextDimension),
      periodLabel: data.meta.periodLabel,
      points: data.points.map((p) => ({
        key: p.key,
        name: p.name,
        value: Number(p.value),
        secondaryValue: p.secondaryValue ?? null,
      })),
    };
  },

  getReportsCenter: () => mockAnalyticsProvider.getReportsCenter(),
  getAiPerformance: () => mockAnalyticsProvider.getAiPerformance(),
  getAdminCenter: () => mockAnalyticsProvider.getAdminCenter(),
};
