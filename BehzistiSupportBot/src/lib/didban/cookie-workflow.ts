import { getConfiguredDatabaseEndpoint } from "@/lib/didban-sources";

export type RequestStepState = "done" | "current" | "remaining" | "skipped";

export type RequestProgressStep = {
  id: string;
  order: number;
  title: string;
  state: RequestStepState;
  detail?: string;
  hours?: number | null;
};

export type RequestProgress = {
  cookieId: number;
  subject: string;
  subjectClassName: string;
  isOpen: boolean;
  currentStepName: string | null;
  pathNote: string;
  lifetimeHours: number | null;
  source: "didban" | "demo";
  steps: RequestProgressStep[];
  /** Counts for quick summary */
  passed: number;
  remaining: number;
};

type UpstreamStep = {
  order?: number;
  statusId?: number;
  name?: string;
  state?: string;
  hours?: number | null;
  cumulativeHours?: number | null;
};

type UpstreamResponse = {
  cookieId?: number;
  subject?: string;
  subjectClassName?: string;
  isOpen?: boolean;
  currentStepName?: string | null;
  pathNote?: string;
  lifetimeHours?: number | null;
  steps?: UpstreamStep[];
  meta?: { note?: string };
};

function normalizeState(s: string | undefined): RequestStepState {
  if (s === "done" || s === "current" || s === "remaining" || s === "skipped") return s;
  return "remaining";
}

function toProgress(data: UpstreamResponse, source: "didban" | "demo"): RequestProgress {
  const steps: RequestProgressStep[] = (data.steps || []).map((s, i) => ({
    id: `s-${s.statusId ?? i}-${s.order ?? i}`,
    order: Number(s.order ?? i + 1),
    title: s.name || "نامشخص",
    state: normalizeState(s.state),
    detail:
      s.hours != null && Number.isFinite(Number(s.hours))
        ? `${Number(s.hours).toFixed(1)} ساعت`
        : undefined,
    hours: s.hours == null ? null : Number(s.hours),
  }));
  const passed = steps.filter((s) => s.state === "done").length;
  const remaining = steps.filter((s) => s.state === "remaining" || s.state === "current").length;
  return {
    cookieId: Number(data.cookieId),
    subject: data.subject || `پرونده ${data.cookieId}`,
    subjectClassName: data.subjectClassName || "نامشخص",
    isOpen: Boolean(data.isOpen),
    currentStepName: data.currentStepName ?? null,
    pathNote: data.pathNote || data.meta?.note || "",
    lifetimeHours: data.lifetimeHours == null ? null : Number(data.lifetimeHours),
    source,
    steps,
    passed,
    remaining,
  };
}

/** Offline/demo path when AiTicket/Didban is unreachable — still shows passed/remaining UX. */
export function buildDemoRequestProgress(cookieId: number): RequestProgress {
  const catalog = [
    "ثبت درخواست",
    "توزیع به کارشناس",
    "رسیدگی توسط پردازش",
    "ارجاع تخصصی",
    "تایید انجام",
    "تایید نهایی",
  ];
  // Deterministic "current" index from cookieId so demos are stable
  const currentIdx = Math.abs(Number(cookieId)) % (catalog.length - 1);
  const steps: UpstreamStep[] = catalog.map((name, i) => ({
    order: i + 1,
    statusId: 100 + i,
    name,
    state: i < currentIdx ? "done" : i === currentIdx ? "current" : "remaining",
    hours: i < currentIdx ? 4 + (i % 3) : i === currentIdx ? 2 : null,
  }));
  return toProgress(
    {
      cookieId,
      subject: `پرونده ${cookieId}`,
      subjectClassName: "پیگیری (نمایش آزمایشی)",
      isOpen: true,
      currentStepName: catalog[currentIdx],
      pathNote:
        "اتصال زنده به دیده‌بان در دسترس نبود — مسیر آزمایشی برای نمایش گام‌های طی‌شده و باقی‌مانده.",
      lifetimeHours: 12 + currentIdx * 3,
      steps,
    },
    "demo",
  );
}

export async function fetchDidbanCookieWorkflow(
  cookieId: number,
): Promise<{ ok: true; progress: RequestProgress } | { ok: false; error: string; progress: RequestProgress }> {
  const base = getConfiguredDatabaseEndpoint().replace(/\/$/, "");
  const url = `${base}/api/v1/analytics/requests/cookie-workflow?cookieId=${encodeURIComponent(String(cookieId))}`;
  try {
    const res = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) {
      const demo = buildDemoRequestProgress(cookieId);
      return {
        ok: false,
        error: `Didban HTTP ${res.status}`,
        progress: demo,
      };
    }
    const data = (await res.json()) as UpstreamResponse;
    if (!data.steps || data.steps.length === 0) {
      // Not found or empty path — still return structured empty with note
      const progress = toProgress(
        {
          ...data,
          cookieId,
          pathNote: data.pathNote || "پرونده در دیده‌بان پیدا نشد یا گامی ثبت نشده است.",
          steps: data.steps || [],
        },
        "didban",
      );
      return { ok: true, progress };
    }
    return { ok: true, progress: toProgress({ ...data, cookieId }, "didban") };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Didban unreachable";
    return { ok: false, error: msg, progress: buildDemoRequestProgress(cookieId) };
  }
}

export function formatRequestProgressAnswer(
  progress: RequestProgress,
  locale: "fa" | "en" = "fa",
): string {
  const current =
    progress.currentStepName ||
    progress.steps.find((s) => s.state === "current")?.title ||
    (locale === "en" ? "unknown" : "نامشخص");
  const status = progress.isOpen
    ? locale === "en"
      ? "open / pending"
      : "باز / در حال پیگیری"
    : locale === "en"
      ? "closed"
      : "بسته‌شده";

  if (locale === "en") {
    return [
      `Request #${progress.cookieId} — ${progress.subject}`,
      `Status: ${status}`,
      `Current step: ${current}`,
      `Passed: ${progress.passed} · Remaining (incl. current): ${progress.remaining}`,
      progress.source === "demo"
        ? "Note: live Didban was unavailable; demo path shown."
        : progress.pathNote || "",
    ]
      .filter(Boolean)
      .join("\n");
  }

  return [
    `درخواست شماره ${progress.cookieId} — ${progress.subject}`,
    `وضعیت: ${status}`,
    `گام فعلی: ${current}`,
    `گام‌های طی‌شده: ${progress.passed} · باقی‌مانده (با گام فعلی): ${progress.remaining}`,
    progress.source === "demo"
      ? "توجه: اتصال زنده دیده‌بان در دسترس نبود؛ مسیر آزمایشی نمایش داده شد."
      : progress.pathNote || "",
  ]
    .filter(Boolean)
    .join("\n");
}
