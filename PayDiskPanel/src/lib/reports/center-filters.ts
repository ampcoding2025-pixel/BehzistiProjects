/** Server + client filter state for dbo.Center browse. */

export type TriFilter = "" | "yes" | "no";

export type CenterListFilters = {
  q: string;
  /** Gregorian YYYY-MM-DD — show Center changes since this day (inclusive). */
  changedSince: string;
  provinceId: string;
  cityId: string;
  isEnabled: TriFilter;
  hasIbn: TriFilter;
  hasAccount: TriFilter;
  hasNationalId: TriFilter;
};

/** Local calendar YYYY-MM-DD. */
export function todayIsoYmd(d = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Cleared state (no filters). */
export const EMPTY_CENTER_FILTERS: CenterListFilters = {
  q: "",
  changedSince: "",
  provinceId: "",
  cityId: "",
  isEnabled: "",
  hasIbn: "",
  hasAccount: "",
  hasNationalId: "",
};

/** First load / reset: only active centers + changes since today. */
export const DEFAULT_CENTER_FILTERS: CenterListFilters = {
  ...EMPTY_CENTER_FILTERS,
  isEnabled: "yes",
  changedSince: todayIsoYmd(),
};

export function centerFiltersActiveCount(f: CenterListFilters): number {
  let n = 0;
  for (const [k, v] of Object.entries(f)) {
    if (typeof v === "string" && v.trim()) n += 1;
  }
  return n;
}

export function parseCenterFilters(
  sp: URLSearchParams | Record<string, string | undefined>,
  opts?: { defaultEnabledYes?: boolean },
): CenterListFilters {
  const get = (key: string) => {
    if (sp instanceof URLSearchParams) return sp.get(key) || "";
    return String(sp[key] || "");
  };
  const tri = (raw: string): TriFilter =>
    raw === "yes" || raw === "no" ? raw : "";

  const hasEnabledParam =
    sp instanceof URLSearchParams
      ? sp.has("isEnabled")
      : Object.prototype.hasOwnProperty.call(sp, "isEnabled");

  let isEnabled = tri(get("isEnabled"));
  if (!hasEnabledParam && opts?.defaultEnabledYes) {
    isEnabled = "yes";
  }

  const changedSinceRaw = get("changedSince").trim() || get("since").trim();
  const changedSince = /^\d{4}-\d{2}-\d{2}$/.test(changedSinceRaw)
    ? changedSinceRaw
    : "";

  return {
    q: get("q").trim(),
    changedSince,
    provinceId: get("provinceId").trim(),
    cityId: get("cityId").trim(),
    isEnabled,
    hasIbn: tri(get("hasIbn")),
    hasAccount: tri(get("hasAccount")),
    hasNationalId: tri(get("hasNationalId")),
  };
}

export function centerFiltersToParams(
  f: CenterListFilters,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(f)) {
    if (typeof v === "string" && v.trim()) out[k] = v.trim();
  }
  // Always send isEnabled so server knows "" vs missing (missing → default yes)
  if (!out.isEnabled) out.isEnabled = f.isEnabled || "";
  return out;
}
