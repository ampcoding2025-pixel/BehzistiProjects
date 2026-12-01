"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { EChartsOption } from "echarts";
import { ChartCard } from "@/components/ChartCard";
import {
  ContributionDrilldown,
  type DrillSelection,
} from "@/components/ContributionDrilldown";
import { EChart } from "@/components/EChart";
import { FishboneDiagram } from "@/components/fishbone/FishboneDiagram";
import { HintTip } from "@/components/HintTip";
import { KpiCard } from "@/components/KpiCard";
import { MagicPenButton } from "@/components/MagicPenButton";
import { EvidenceStatusBadge } from "@/components/EvidenceStatusBadge";
import { EvidenceValidationPanel } from "@/components/EvidenceValidationPanel";
import { RateContributionTable } from "@/components/RateContributionTable";
import { RelatedKpiCharts } from "@/components/RelatedKpiCharts";
import { RelatedKpiDiscovery } from "@/components/RelatedKpiDiscovery";
import {
  autonomousScan,
  createAction,
  createPlan,
  fetchOverview,
  investigateKpi,
  type AutonomousScanResponse,
  type InvestigateFilters,
  type InvestigationResponse,
  type OverviewResponse,
  type PeriodKey,
  type RelatedKpiMeta,
} from "@/lib/api";
import { faAnomalyTitle, faSeverity } from "@/lib/faLabels";
import { familyLabelFor, relatedKpiIds } from "@/lib/kpiFamilies";
import { delayRawToDays, formatFaNumber, formatFaPercent } from "@/lib/utils";
import type { FishboneCause } from "@/types/fishbone";

function relatedIdsFromInvestigation(inv: InvestigationResponse | null, fallbackPrimary: string): string[] {
  const fromAgent =
    inv?.relatedKpis?.map((r) => r.id) ||
    inv?.meta?.relatedKpis?.map((r) => r.id) ||
    [];
  if (fromAgent.length) {
    return [fallbackPrimary, ...fromAgent.filter((id) => id !== fallbackPrimary)];
  }
  return relatedKpiIds(fallbackPrimary);
}

function relatedMetaFromInvestigation(inv: InvestigationResponse | null): RelatedKpiMeta[] {
  return inv?.relatedKpis || inv?.meta?.relatedKpis || [];
}

function filtersFromDrill(selection: DrillSelection): InvestigateFilters {
  return {
    regionId: selection.region?.id ?? null,
    departmentId: selection.department?.id ?? null,
    subjectId: selection.subject?.id ?? null,
  };
}

function hasActiveDrill(filters: InvestigateFilters): boolean {
  return filters.regionId != null || filters.departmentId != null || filters.subjectId != null;
}

const PERIODS: { value: PeriodKey; label: string }[] = [
  { value: "1m", label: "ماه گذشته" },
  { value: "30d", label: "۳۰ روز" },
  { value: "90d", label: "۹۰ روز" },
  { value: "ytd", label: "از ابتدای سال" },
];

function barOption(title: string, rows: { name: string; value: number }[]): EChartsOption {
  const data = [...rows].reverse();
  return {
    grid: { left: 12, right: 24, top: 8, bottom: 8, containLabel: true },
    tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
    xAxis: { type: "value" },
    yAxis: {
      type: "category",
      data: data.map((r) => r.name),
      axisLabel: { width: 140, overflow: "truncate" },
    },
    series: [
      {
        name: title,
        type: "bar",
        data: data.map((r) => r.value),
        itemStyle: { color: "#0f766e" },
      },
    ],
  };
}

function SectionTitle({
  step,
  title,
  subtitle,
}: {
  step?: string;
  title: string;
  subtitle?: string;
}) {
  return (
    <div className="mb-3">
      <h2 className="text-base font-bold text-slate-900">
        {step ? <span className="ml-2 text-[var(--brand)]">{step}</span> : null}
        {title}
      </h2>
      {subtitle ? <p className="mt-1 text-xs text-[var(--muted)]">{subtitle}</p> : null}
    </div>
  );
}

export function InvestigationWorkspace() {
  const [period, setPeriod] = useState<PeriodKey>("1m");
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [selectedKpi, setSelectedKpi] = useState<string | null>(null);
  const [investigation, setInvestigation] = useState<InvestigationResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [investigating, setInvestigating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [autoScan, setAutoScan] = useState<AutonomousScanResponse | null>(null);
  const [scanning, setScanning] = useState(false);
  const [loadingKpiId, setLoadingKpiId] = useState<string | null>(null);
  const [investigationBundle, setInvestigationBundle] = useState<Record<string, InvestigationResponse>>({});
  const [bundleProgress, setBundleProgress] = useState<string | null>(null);
  const [pdcaPlanId, setPdcaPlanId] = useState<string | null>(null);
  const [, setPdcaActionId] = useState<string | null>(null);
  const [drillSelection, setDrillSelection] = useState<DrillSelection>({});
  const [drillLoading, setDrillLoading] = useState(false);
  const reportRef = useRef<HTMLDivElement | null>(null);
  const drillSeq = useRef(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const data = await fetchOverview(period);
        if (cancelled) return;
        setOverview(data);
        if (!selectedKpi && data.kpis[0]) setSelectedKpi(data.kpis[0].id);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [period]); // eslint-disable-line react-hooks/exhaustive-deps

  function openInvestigation(result: InvestigationResponse, kpiId: string) {
    setSelectedKpi(kpiId);
    setInvestigation(result);
    setInvestigationBundle((prev) => ({ ...prev, [kpiId]: result }));
    setPdcaPlanId(null);
    setPdcaActionId(null);
    setActionMsg(null);
    requestAnimationFrame(() => {
      reportRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  async function loadRelatedBundle(
    primaryId: string,
    filters?: InvestigateFilters,
    opts?: { keepPrimaryOpen?: boolean; forceIds?: string[] },
  ) {
    const related = opts?.forceIds || relatedKpiIds(primaryId);
    const ids = [primaryId, ...related.filter((id) => id !== primaryId)];
    const next: Record<string, InvestigationResponse> = {};
    const fam = familyLabelFor(primaryId);
    setBundleProgress(
      fam
        ? `عامل در حال آماده‌سازی شاخص‌های مرتبط خانواده «${fam}» (${ids.length})…`
        : `عامل در حال کشف و تحقیق ${ids.length} شاخص مرتبط برای ریشه‌یابی…`,
    );

    for (let i = 0; i < ids.length; i++) {
      const id = ids[i]!;
      setBundleProgress(`تحقیق ${i + 1} از ${ids.length}: ${id}`);
      try {
        const result = await investigateKpi(
          id,
          period,
          false,
          hasActiveDrill(filters || {}) ? filters : undefined,
        );
        next[id] = result;
        setInvestigationBundle((prev) => ({ ...prev, ...next }));
        if (id === primaryId && opts?.keepPrimaryOpen !== false) {
          setInvestigation(result);
        }
      } catch (e) {
        setError(`${id}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    setBundleProgress(
      `عامل ${Object.keys(next).length} شاخص مرتبط را برای ریشه‌یابی آماده کرد`,
    );
    return next;
  }

  async function runInvestigation(kpiId: string) {
    setSelectedKpi(kpiId);
    setLoadingKpiId(kpiId);
    setInvestigating(true);
    setError(null);
    setActionMsg(null);
    setDrillSelection({});
    try {
      // 1) Primary investigate — KPI agent discovers related KPIs
      setBundleProgress("عامل KPI در حال کشف شاخص‌های مرتبط…");
      const primary = await investigateKpi(kpiId, period, false);
      openInvestigation(primary, kpiId);

      // 2) Load agent-discovered siblings (charts + root-cause context)
      const ids = relatedIdsFromInvestigation(primary, kpiId);
      if (ids.length > 1) {
        await loadRelatedBundle(kpiId, undefined, { forceIds: ids, keepPrimaryOpen: true });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setInvestigating(false);
      setLoadingKpiId(null);
    }
  }

  const applyDrillSelection = useCallback(
    async (next: DrillSelection) => {
      setDrillSelection(next);
      if (!selectedKpi || !investigation) return;
      const filters = filtersFromDrill(next);
      const seq = ++drillSeq.current;
      setDrillLoading(true);
      setError(null);
      try {
        const ids = relatedIdsFromInvestigation(investigation, selectedKpi);
        await loadRelatedBundle(
          selectedKpi,
          hasActiveDrill(filters) ? filters : undefined,
          { keepPrimaryOpen: true, forceIds: ids },
        );
        if (seq !== drillSeq.current) return;
      } catch (e) {
        if (seq === drillSeq.current) {
          setError(e instanceof Error ? e.message : String(e));
        }
      } finally {
        if (seq === drillSeq.current) setDrillLoading(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selectedKpi, period, investigation],
  );

  async function runAutonomousScan(autoInvestigate: boolean) {
    setScanning(true);
    setError(null);
    setBundleProgress(null);
    setInvestigation(null);
    setSelectedKpi(null);
    setLoadingKpiId(null);
    setDrillSelection({});
    try {
      const result = await autonomousScan(period, {
        autoInvestigate: false,
        useLlm: false,
      });
      setAutoScan(result);

      if (!autoInvestigate) return;

      const alerts = result.alerts;
      if (!alerts.length) {
        setBundleProgress("انحرافی برای تحقیق یافت نشد.");
        return;
      }

      const nextBundle: Record<string, InvestigationResponse> = {};
      for (let i = 0; i < alerts.length; i++) {
        const alert = alerts[i]!;
        setBundleProgress(`در حال تحقیق ${i + 1} از ${alerts.length}: ${alert.label || alert.kpiId}`);
        try {
          nextBundle[alert.kpiId] = await investigateKpi(alert.kpiId, period, false);
          setInvestigationBundle({ ...nextBundle });
        } catch (e) {
          setError(`${alert.label || alert.kpiId}: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
      setInvestigationBundle(nextBundle);
      setBundleProgress(`آماده شد — ${Object.keys(nextBundle).length} شاخص. روی هر مورد کلیک کنید.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setScanning(false);
      setLoadingKpiId(null);
    }
  }

  const trendOption: EChartsOption = useMemo(() => {
    const rows = overview?.volumeTrend ?? [];
    return {
      grid: { left: 40, right: 16, top: 24, bottom: 32 },
      tooltip: { trigger: "axis" },
      legend: { data: ["پرونده", "شکایت"], top: 0 },
      xAxis: { type: "category", data: rows.map((r) => r.label) },
      yAxis: { type: "value" },
      series: [
        { name: "پرونده", type: "line", data: rows.map((r) => r.requests), smooth: true, color: "#0f766e" },
        { name: "شکایت", type: "line", data: rows.map((r) => r.complaints), smooth: true, color: "#b45309" },
      ],
    };
  }, [overview]);

  const replySeriesOption: EChartsOption = useMemo(() => {
    const series = investigation?.deepDive?.series ?? [];
    const cpLabel = investigation?.deepDive?.changepoint?.detected
      ? investigation.deepDive.changepoint.label
      : null;
    return {
      grid: { left: 40, right: 16, top: 28, bottom: 32 },
      tooltip: { trigger: "axis" },
      xAxis: { type: "category", data: series.map((r) => r.label) },
      yAxis: { type: "value", name: "٪", max: 100 },
      series: [
        {
          name: "نرخ پاسخ",
          type: "line",
          data: series.map((r) => r.value),
          smooth: true,
          color: "#0f766e",
          markLine: cpLabel
            ? {
                symbol: "none",
                label: { formatter: "نقطه تغییر", position: "insideEndTop" },
                data: [{ xAxis: cpLabel }],
                lineStyle: { color: "#b45309", type: "dashed" },
              }
            : undefined,
        },
      ],
    };
  }, [investigation]);

  const subjectRateOption: EChartsOption = useMemo(() => {
    const rows = (investigation?.deepDive?.subjectDrill ?? [])
      .filter((r) => !r.isVoiceNoise && r.value != null)
      .slice(0, 10)
      .map((r) => ({ name: r.name, value: r.value ?? 0 }));
    return barOption("نرخ پاسخ", rows);
  }, [investigation]);

  const hasAlerts = Boolean(autoScan?.alerts?.length);
  const selectedAlert = autoScan?.alerts.find((a) => a.kpiId === selectedKpi);

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 p-5">
      {/* ——— سرصفحه ——— */}
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-[var(--brand)]">آی‌تیکت · پلتفرم هوش سازمانی</p>
          <h1 className="mt-1 text-xl font-bold text-slate-900">فضای تحلیل شاخص و بهبود مستمر</h1>
          {overview?.meta?.periodLabel ? (
            <p className="mt-1 text-sm text-slate-500">
              بازه: {overview.meta.periodLabel} · دامنه: ستاد ملی
            </p>
          ) : null}
        </div>
        <label className="text-sm text-slate-600">
          بازه
          <select
            className="mr-2 rounded-md border border-[var(--border)] bg-white px-3 py-2 text-sm"
            value={period}
            onChange={(e) => setPeriod(e.target.value as PeriodKey)}
          >
            {PERIODS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
      </header>

      {error ? (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>
      ) : null}

      {/* ——— ۱) تصویر کلی ——— */}
      <section className="rounded-xl border border-[var(--border)] bg-white p-4">
        <SectionTitle step="۱." title="تصویر کلی حجم" subtitle="روند پرونده و شکایت در بازه انتخاب‌شده" />
        <EChart option={trendOption} height={240} />
      </section>

      {/* ——— ۲) پایش و انتخاب شاخص ——— */}
      <section className="rounded-xl border border-[var(--border)] bg-white p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <SectionTitle
            step="۲."
            title="پایش انحراف و انتخاب شاخص"
            subtitle="با کلیک روی کارت، عامل‌ها شاخص‌های مرتبط را پیدا می‌کنند و نمودارهای متصل می‌سازند"
          />
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={scanning}
                title="فقط فهرست انحراف‌ها را می‌سازد؛ تحقیق خودکار اجرا نمی‌شود"
                onClick={() => void runAutonomousScan(false)}
                className="rounded-md border border-[var(--border)] bg-white px-3 py-2 text-sm text-slate-800 hover:bg-slate-50 disabled:opacity-60"
              >
                {scanning ? "در حال پایش…" : "پایش انحراف‌ها"}
              </button>
              <HintTip
                text="سریع و سبک: همه شاخص‌ها را با هدف مقایسه می‌کند و فقط کارت‌های دارای انحراف/هشدار را نشان می‌دهد. تحقیق هوشمند را خودش اجرا نمی‌کند — بعداً با قلم جادویی روی هر کارت تحقیق را باز کنید."
              />
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={scanning}
                title="پس از پایش، برای هر شاخص هشدار تحقیق هوشمند را هم اجرا می‌کند"
                onClick={() => void runAutonomousScan(true)}
                className="rounded-md bg-[var(--brand)] px-3 py-2 text-sm text-white hover:opacity-90 disabled:opacity-60"
              >
                {scanning ? "در حال پایش و تحقیق…" : "پایش و تحقیق همه"}
              </button>
              <HintTip
                text="کامل‌تر و زمان‌برتر: ابتدا مثل دکمه قبل پایش می‌کند، سپس برای همه شاخص‌های هشدار، تحقیق هوشمند را پشت‌سرهم اجرا و گزارش‌ها را آماده می‌کند. مناسب وقتی می‌خواهید بدون کلیک جداگانه روی هر کارت، همه گزارش‌ها آماده باشند."
              />
            </div>
          </div>
        </div>
        <div className="mb-3 space-y-2 rounded-md border border-slate-100 bg-slate-50 px-3 py-2 text-[11px] leading-5 text-slate-600">
          <p>
            <span className="font-medium text-slate-800">تفاوت دکمه‌ها:</span> «پایش انحراف‌ها» فقط فهرست هشدارها را می‌سازد؛
            «پایش و تحقیق همه» همان پایش را انجام می‌دهد و برای هر هشدار، گزارش تحقیق را هم آماده می‌کند.
          </p>
          <p>
            راهنما: روی{" "}
            <span className="inline-flex align-middle">
              <MagicPenButton title="قلم جادویی تحقیق هوشمند" />
            </span>{" "}
            در گوشه کارت کلیک کنید تا تحقیق همان شاخص باز شود. در بخش علل ریشه‌ای، همان قلم برای ثبت اقدام اصلاحی هر دسته است.
          </p>
        </div>

        {bundleProgress ? (
          <p className="mb-3 rounded-md border border-teal-100 bg-teal-50 px-3 py-2 text-xs text-teal-900">
            {bundleProgress}
          </p>
        ) : null}

        {autoScan ? (
          <p className="mb-3 text-sm text-slate-600">
            {formatFaNumber(autoScan.summary.kpisScanned)} شاخص بررسی شد ·{" "}
            {formatFaNumber(autoScan.summary.alerts)} هشدار (بحرانی{" "}
            {formatFaNumber(autoScan.summary.critical)} / هشدار {formatFaNumber(autoScan.summary.warning)})
          </p>
        ) : null}

        {hasAlerts ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {autoScan!.alerts.map((a) => {
              const ready = Boolean(investigationBundle[a.kpiId]);
              const active = selectedKpi === a.kpiId;
              const busy = loadingKpiId === a.kpiId;
              return (
                <button
                  key={a.kpiId}
                  type="button"
                  disabled={busy}
                  title="برای مشاهده یا شروع تحقیق هوشمند کلیک کنید"
                  onClick={() => void runInvestigation(a.kpiId)}
                  className={`relative rounded-xl border p-4 pt-5 text-right transition ${
                    active
                      ? "border-teal-600 bg-teal-50 shadow-sm"
                      : "border-slate-200 bg-slate-50/50 hover:border-slate-300 hover:bg-white"
                  }`}
                >
                  <span className="absolute left-2 top-2">
                    <MagicPenButton
                      nested
                      title={busy ? "در حال تحقیق…" : ready || active ? "مشاهده گزارش هوشمند" : "شروع تحقیق هوشمند"}
                      busy={busy}
                      onClick={() => void runInvestigation(a.kpiId)}
                    />
                  </span>
                  <div className="flex items-start justify-between gap-2 pl-10">
                    <span className="text-sm font-semibold text-slate-900">{a.label || a.kpiId}</span>
                    <span
                      className={
                        a.severity === "critical"
                          ? "rounded bg-rose-100 px-1.5 py-0.5 text-[10px] text-rose-800"
                          : "rounded bg-amber-100 px-1.5 py-0.5 text-[10px] text-amber-800"
                      }
                    >
                      {faSeverity(a.severity)}
                    </span>
                  </div>
                  <div className="mt-2 text-2xl font-bold tabular-nums text-slate-900">
                    {a.value != null ? formatFaNumber(a.value, 1) : "—"}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-500">
                    {a.gapToTarget != null ? <span>فاصله از هدف: {formatFaNumber(a.gapToTarget, 1)}</span> : null}
                    {a.deltaPercent != null ? <span>تغییر: {formatFaPercent(a.deltaPercent)}</span> : null}
                  </div>
                </button>
              );
            })}
          </div>
        ) : autoScan ? (
          <p className="text-sm text-emerald-700">در این بازه انحراف منفی نسبت به هدف یافت نشد.</p>
        ) : loading ? (
          <p className="text-sm text-[var(--muted)]">در حال بارگذاری شاخص‌ها…</p>
        ) : (
          <div className="grid items-start gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {(overview?.kpis ?? []).map((kpi) => (
              <KpiCard
                key={kpi.id}
                kpi={kpi}
                selected={selectedKpi === kpi.id}
                onOpen={(id) => void runInvestigation(id)}
              />
            ))}
          </div>
        )}
      </section>

      {/* ——— گزارش شاخص انتخاب‌شده ——— */}
      <div ref={reportRef} className="scroll-mt-4 space-y-5">
        {investigating && !investigation ? (
          <section className="rounded-xl border border-dashed border-slate-200 bg-white px-4 py-12 text-center text-sm text-slate-500">
            در حال تهیه گزارش…
          </section>
        ) : null}

        {investigation ? (
          <>
            <section className="rounded-xl border border-[var(--border)] bg-gradient-to-l from-teal-50/80 to-white p-4">
              <SectionTitle
                step="۳."
                title={`گزارش: ${investigation.kpi.label}`}
                subtitle="خلاصه وضعیت شاخص انتخاب‌شده"
              />
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-lg border border-slate-100 bg-white px-3 py-3">
                  <p className="text-[11px] text-slate-500">مقدار فعلی</p>
                  <p className="mt-1 text-xl font-bold tabular-nums text-slate-900">
                    {investigation.kpi.unit === "percent"
                      ? formatFaPercent(investigation.kpi.value ?? 0)
                      : formatFaNumber(investigation.kpi.value ?? 0)}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-100 bg-white px-3 py-3">
                  <p className="text-[11px] text-slate-500">فاصله از هدف</p>
                  <p className="mt-1 text-xl font-bold tabular-nums text-slate-900">
                    {investigation.kpi.gapToTarget != null
                      ? formatFaNumber(investigation.kpi.gapToTarget, 1)
                      : "—"}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-100 bg-white px-3 py-3">
                  <p className="text-[11px] text-slate-500">تغییر دوره قبل (نسبی / واحد درصدی)</p>
                  <p className="mt-1 text-xl font-bold tabular-nums text-slate-900">
                    {(investigation.kpi as { deltaRelativePercent?: number | null }).deltaRelativePercent !=
                      null || investigation.kpi.deltaPercent != null
                      ? formatFaPercent(
                          (investigation.kpi as { deltaRelativePercent?: number | null })
                            .deltaRelativePercent ?? investigation.kpi.deltaPercent ?? 0,
                        )
                      : "—"}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    نسبی٪
                    {(investigation.kpi as { deltaPercentagePoints?: number | null }).deltaPercentagePoints !=
                    null
                      ? ` · مطلق: ${formatFaNumber(
                          (investigation.kpi as { deltaPercentagePoints?: number | null })
                            .deltaPercentagePoints ?? 0,
                          1,
                        )} واحد درصدی`
                      : ""}
                    {investigation.kpi.priorValue != null
                      ? ` · قبل: ${formatFaNumber(investigation.kpi.priorValue, 1)}`
                      : ""}
                  </p>
                  {selectedAlert ? (
                    <p className="mt-1 text-[11px] text-slate-500">شدت: {faSeverity(selectedAlert.severity)}</p>
                  ) : null}
                </div>
              </div>
            </section>

            <EvidenceValidationPanel
              validation={investigation.evidenceValidation}
              epistemic={investigation.epistemicStatus}
              caseAssociation={
                investigation.caseLevelAssociation ||
                (investigation.process as { caseLevelAssociation?: InvestigationResponse["caseLevelAssociation"] } | undefined)
                  ?.caseLevelAssociation
              }
            />

            {investigation.managementReport ? (
              <section className="rounded-xl border border-[var(--border)] bg-white p-4">
                <SectionTitle
                  step="۴."
                  title="گزارش مدیریتی (A–J)"
                  subtitle="حقایق، فرضیه‌ها، محدودیت‌ها و PDCA — بدون ادعای علّی ساختگی"
                />
                <div className="space-y-4 text-sm leading-7 text-slate-700">
                  {investigation.managementReport.executiveSummary ? (
                    <div>
                      <h3 className="font-semibold text-slate-900">A. خلاصه اجرایی</h3>
                      <p className="mt-1">{investigation.managementReport.executiveSummary}</p>
                    </div>
                  ) : null}
                  <div>
                    <h3 className="font-semibold text-slate-900">B. چه اتفاقی افتاد؟</h3>
                    <p className="mt-1">{investigation.managementReport.whatHappened}</p>
                  </div>
                  {investigation.managementReport.where ? (
                    <div>
                      <h3 className="font-semibold text-slate-900">C. کجا رخ داد؟</h3>
                      <p className="mt-1">{investigation.managementReport.where}</p>
                    </div>
                  ) : null}
                  {investigation.managementReport.contribution ? (
                    <div>
                      <h3 className="font-semibold text-slate-900">D. چه چیزی به انحراف کمک کرد؟</h3>
                      <p className="mt-1">{investigation.managementReport.contribution}</p>
                    </div>
                  ) : null}
                  <div>
                    <h3 className="font-semibold text-slate-900">E. فرضیه‌های اصلی</h3>
                    <p className="mt-1">{investigation.managementReport.why}</p>
                    {investigation.hypotheses?.length ? (
                      <ul className="mt-2 space-y-2">
                        {investigation.hypotheses.slice(0, 6).map((h) => (
                          <li
                            key={h.id}
                            className="rounded-md border border-slate-100 bg-slate-50/70 px-2.5 py-2 text-xs"
                          >
                            <div className="mb-1 flex flex-wrap items-center gap-1.5">
                              <EvidenceStatusBadge status={h.evidenceStatus || h.status} />
                              {h.category ? (
                                <span className="text-slate-500">{h.category}</span>
                              ) : null}
                            </div>
                            <p className="text-slate-700">{h.statement}</p>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                  {investigation.managementReport.rootCause ? (
                    <div>
                      <h3 className="font-semibold text-slate-900">F. علت ریشه‌ای محتمل</h3>
                      <p className="mt-1">{investigation.managementReport.rootCause}</p>
                    </div>
                  ) : null}
                  {investigation.managementReport.evidence?.length ? (
                    <div>
                      <h3 className="font-semibold text-slate-900">شواهد کلیدی</h3>
                      <ul className="mt-1 list-disc space-y-1 pr-5 text-slate-600">
                        {investigation.managementReport.evidence.slice(0, 6).map((e, i) => (
                          <li key={`${i}-${e.slice(0, 20)}`}>{e}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  {investigation.managementReport.whatToDo?.length ? (
                    <div>
                      <h3 className="font-semibold text-slate-900">G. پیشنهاد اقدام</h3>
                      <ul className="mt-1 list-disc space-y-1 pr-5">
                        {investigation.managementReport.whatToDo.map((t) => (
                          <li key={t}>{t}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  {investigation.managementReport.expectedImpact ? (
                    <div>
                      <h3 className="font-semibold text-slate-900">اثر مورد انتظار</h3>
                      <p className="mt-1">{investigation.managementReport.expectedImpact}</p>
                    </div>
                  ) : null}
                  {investigation.managementReport.unknowns ? (
                    <div>
                      <h3 className="font-semibold text-slate-900">H. آنچه هنوز نمی‌دانیم</h3>
                      <p className="mt-1 text-amber-950">{investigation.managementReport.unknowns}</p>
                    </div>
                  ) : null}
                  {investigation.managementReport.pdca ? (
                    <div>
                      <h3 className="font-semibold text-slate-900">I. برنامه PDCA</h3>
                      <p className="mt-1">{investigation.managementReport.pdca}</p>
                    </div>
                  ) : null}
                  {investigation.managementReport.actionsWorked ? (
                    <div className="rounded-lg border border-amber-100 bg-amber-50/60 px-3 py-2 text-xs text-amber-950">
                      <span className="font-semibold">J. یادگیری از اقدامات قبلی: </span>
                      {investigation.managementReport.actionsWorked}
                      {investigation.managementReport.followUp
                        ? ` — ${investigation.managementReport.followUp}`
                        : null}
                    </div>
                  ) : null}
                </div>
              </section>
            ) : null}

            <section className="rounded-xl border border-[var(--border)] bg-white p-4">
              <SectionTitle
                step="۵."
                title="کشف عامل: شاخص‌های مرتبط برای ریشه‌یابی"
                subtitle="عامل KPI شاخص‌های هم‌بسته را پیدا می‌کند تا علت ریشه‌ای روشن‌تر شود"
              />
              <RelatedKpiDiscovery
                items={relatedMetaFromInvestigation(investigation)}
                primaryId={investigation.kpi.id}
                busyId={loadingKpiId}
                onSelect={(id) => void runInvestigation(id)}
              />
              <div className="mt-4">
                <RelatedKpiCharts
                  primaryKpiId={investigation.kpi.id}
                  bundle={investigationBundle}
                  loading={drillLoading || investigating}
                />
              </div>
            </section>

            <section className="rounded-xl border border-[var(--border)] bg-white p-4">
              <SectionTitle
                step="۵ب."
                title="کجا متمرکز است؟"
                subtitle="کلیک روی میله‌ها، فیلتر مشترک همه نمودارهای بالا را اعمال می‌کند (دریل متقابل)"
              />
              <ContributionDrilldown
                region={investigation.contribution.region}
                department={investigation.contribution.department}
                subject={investigation.contribution.subject}
                selection={drillSelection}
                onSelectionChange={(next) => void applyDrillSelection(next)}
                loading={drillLoading}
              />
              <div className="mt-4 grid gap-3 lg:grid-cols-2">
                <RateContributionTable
                  title="جدول کشش استان‌ها"
                  rows={investigation.contribution.region}
                  measure={investigation.contributionMeasure}
                />
                <RateContributionTable
                  title="جدول کشش واحدها"
                  rows={investigation.contribution.department}
                  measure={investigation.contributionMeasure}
                />
              </div>
            </section>

            {investigation.process?.byStatus?.length ? (
              <section className="rounded-xl border border-[var(--border)] bg-white p-4">
                <SectionTitle
                  step="۶."
                  title="تأخیر در فرایند"
                  subtitle="میانگین تأخیر گردش کار بر حسب روز"
                />
                <div className="grid gap-4 lg:grid-cols-3">
                  <ChartCard title="بر اساس وضعیت">
                    <EChart
                      option={barOption(
                        "میانگین تأخیر (روز)",
                        investigation.process.byStatus.slice(0, 8).map((r) => ({
                          name: r.name,
                          value: r.avgDelayDays ?? delayRawToDays(r.avgDelay),
                        })),
                      )}
                      height={260}
                    />
                  </ChartCard>
                  <ChartCard title="بر اساس واحد">
                    <EChart
                      option={barOption(
                        "میانگین تأخیر (روز)",
                        (investigation.process.byDepartment ?? []).slice(0, 8).map((r) => ({
                          name: r.name,
                          value: r.avgDelayDays ?? delayRawToDays(r.avgDelay),
                        })),
                      )}
                      height={260}
                    />
                  </ChartCard>
                  <ChartCard title="بر اساس فرد">
                    <EChart
                      option={barOption(
                        "میانگین تأخیر (روز)",
                        (investigation.process.byPerson ?? []).slice(0, 8).map((r) => ({
                          name: r.name,
                          value: r.avgDelayDays ?? delayRawToDays(r.avgDelay),
                        })),
                      )}
                      height={260}
                    />
                  </ChartCard>
                </div>
              </section>
            ) : null}

            <section className="rounded-xl border border-[var(--border)] bg-white p-4">
              <SectionTitle
                step="۷."
                title="علل ریشه‌ای"
                subtitle="استخوان «شاخص‌های هم‌بسته» از کشف عامل می‌آید — روی قلم جادویی هر دسته اقدام اصلاحی ثبت کنید"
              />
              <FishboneDiagram
                investigationId={investigation.investigationId}
                kpiId={investigation.kpi.id}
                problemHint={
                  investigation.fishbone?.effect?.detail ||
                  `${investigation.kpi.label} = ${investigation.kpi.value}${
                    investigation.kpi.gapToTarget != null
                      ? ` · فاصله از هدف ${investigation.kpi.gapToTarget}`
                      : ""
                  }`
                }
                agentFishbone={investigation.fishbone}
                evidenceHints={(investigation.evidence || []).map((e) => ({
                  id: e.id,
                  claim: e.claim,
                  support: e.support,
                }))}
                onCreateActionFromCause={(cause: FishboneCause) => {
                  void (async () => {
                    try {
                      const action = await createAction({
                        kpiId: investigation.kpi.id,
                        title: `علت ریشه‌ای: ${cause.text}`,
                        investigationId: investigation.investigationId,
                        planId: pdcaPlanId || undefined,
                        notes: cause.evidence || "از علت تأییدشده در نمودار استخوان ماهی",
                        baselineValue:
                          typeof investigation.kpi.value === "number" ? investigation.kpi.value : undefined,
                      });
                      setPdcaActionId(action.id);
                      setActionMsg("اقدام از علت تأییدشده ثبت شد.");
                    } catch (e) {
                      setActionMsg(e instanceof Error ? e.message : String(e));
                    }
                  })();
                }}
                onCreateActionFromCategory={async (draft) => {
                  const plan =
                    pdcaPlanId ||
                    (
                      await createPlan({
                        kpiId: investigation.kpi.id,
                        title: draft.title,
                        investigationId: investigation.investigationId,
                        targetValue: investigation.kpi.target?.targetValue,
                        owner: draft.owner || "hq",
                        expectedResult: draft.expectedImpact,
                        status: "active",
                      })
                    ).id;
                  if (!pdcaPlanId) setPdcaPlanId(plan);
                  const action = await createAction({
                    kpiId: investigation.kpi.id,
                    title: draft.title,
                    investigationId: investigation.investigationId,
                    planId: plan,
                    owner: draft.owner,
                    notes: `${draft.notes}\n\nاثر مورد انتظار: ${draft.expectedImpact}`,
                    baselineValue:
                      typeof investigation.kpi.value === "number" ? investigation.kpi.value : undefined,
                  });
                  setPdcaActionId(action.id);
                  setActionMsg(`اقدام اصلاحی دسته «${draft.categoryName}» ثبت شد.`);
                }}
              />
              {actionMsg ? <p className="mt-3 text-xs text-slate-600">{actionMsg}</p> : null}
            </section>

            {investigation.deepDive ? (
              <section className="rounded-xl border border-[var(--border)] bg-white p-4">
                <SectionTitle step="۸." title="روند نرخ پاسخ" subtitle="سری زمانی و جزئیات موضوعی" />
                <div className="grid gap-4 lg:grid-cols-2">
                  <ChartCard
                    title="روند ماهانه"
                    subtitle={
                      investigation.deepDive.changepoint?.detected
                        ? `نقطه تغییر حول ${investigation.deepDive.changepoint.label}`
                        : undefined
                    }
                  >
                    <EChart option={replySeriesOption} height={260} />
                  </ChartCard>
                  <ChartCard title="نرخ پاسخ بر اساس موضوع">
                    <EChart option={subjectRateOption} height={260} />
                  </ChartCard>
                </div>
              </section>
            ) : null}

            {investigation.statistical?.anomalies?.length ? (
              <section className="rounded-xl border border-[var(--border)] bg-white p-4">
                <SectionTitle step="۹." title="هشدارهای آماری" subtitle="نشانه‌های عددی — علت قطعی نیستند" />
                <div className="overflow-x-auto rounded-md border border-slate-100">
                  <table className="w-max min-w-full border-collapse text-sm">
                    <thead>
                      <tr className="border-b border-slate-100 bg-slate-50/80 text-xs text-slate-500">
                        <th className="whitespace-nowrap px-3 py-2 text-right font-medium">شدت</th>
                        <th className="whitespace-nowrap px-3 py-2 text-right font-medium">نوع</th>
                        <th className="px-3 py-2 text-right font-medium">توضیح</th>
                      </tr>
                    </thead>
                    <tbody>
                      {investigation.statistical.anomalies.map((a) => (
                        <tr key={a.id} className="border-b border-slate-50 last:border-0">
                          <td className="whitespace-nowrap px-3 py-2 align-middle">
                            <span
                              className={
                                a.severity === "critical"
                                  ? "inline-block rounded bg-rose-100 px-1.5 py-0.5 text-xs text-rose-800"
                                  : "inline-block rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-800"
                              }
                            >
                              {faSeverity(a.severity)}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 align-middle font-medium text-slate-900">
                            {faAnomalyTitle(a.rule, a.title)}
                          </td>
                          <td className="px-3 py-2 align-middle text-xs leading-6 text-slate-600">{a.detail}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            ) : null}
          </>
        ) : !investigating ? (
          <section className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 px-4 py-10 text-center text-sm text-slate-500">
            برای مشاهده گزارش کامل، یک شاخص را از بخش پایش انتخاب کنید.
          </section>
        ) : null}
      </div>
    </div>
  );
}
