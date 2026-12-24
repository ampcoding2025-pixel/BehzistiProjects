/**
 * Admin-configured center pivot report formats (per MakeOverSupplyLocationId).
 * Stored under data/yarane-report-formats.json
 */
import { promises as fs } from "fs";
import path from "path";

export type YaraneCenterReportColLabels = {
  nationalId?: string;
  account?: string;
  licenseNature?: string;
};

export type YaraneCenterReportFormat = {
  id: string;
  /** Title with optional `{month}` placeholder → e.g. «شهریور ماه» */
  titleTemplate: string;
  /** Supply ids that use this layout */
  supplyLocationIds: number[];
  /**
   * Preferred UniverseSubsidy bands (ریال). Actual distinct amounts in the
   * calc are merged in so unexpected rates still appear.
   */
  fixedBands: number[];
  /** When true, include any amount present in pay rows beyond fixedBands */
  includeDynamicBands: boolean;
  /**
   * Optional header labels for bands (key = String(amount)).
   * Example CBR: 600000 → «مراکز درجه ۳»
   */
  bandLabels?: Record<string, string>;
  /** Optional identity / nature / account column titles */
  colLabels?: YaraneCenterReportColLabels;
};

export type YaraneCenterReportFormatsFile = {
  formats: YaraneCenterReportFormat[];
  updatedAt?: string;
  updatedBy?: string;
};

const DATA_FILE = path.join(
  process.cwd(),
  "data",
  "yarane-report-formats.json",
);

/** Defaults: فرزندان (104…) + CBR شهری (50/51). */
export const DEFAULT_YARANE_CENTER_REPORT_FORMATS: YaraneCenterReportFormat[] = [
  {
    id: "children-nursery",
    titleTemplate:
      "کمک هزینه نگهداری فرزندان در شیرخوارگاه ها ، مراکز و موسسات غیردولتی {month}",
    supplyLocationIds: [104, 106, 108, 110],
    fixedBands: [100_000_000, 120_000_000, 125_000_000, 150_000_000],
    includeDynamicBands: true,
  },
  {
    id: "cbr-urban",
    titleTemplate: "ارائه خدمات توانبخشی مبتنی بر جامعه شهری {month}",
    supplyLocationIds: [50, 51],
    fixedBands: [600_000, 700_000, 800_000],
    includeDynamicBands: false,
    bandLabels: {
      "600000": "مراکز درجه ۳",
      "700000": "مراکز درجه ۲",
      "800000": "مراکز درجه ۱",
    },
    colLabels: {
      nationalId: "کد ملی / شناسه صاحب حساب",
      licenseNature: "نوع موسسه / مرکز",
      account: "شماره شبا",
    },
  },
];

function normalizeBandLabels(
  raw: unknown,
): Record<string, string> | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const amt = Number(String(k).replace(/,/g, ""));
    const label = String(v || "").trim();
    if (!Number.isFinite(amt) || amt <= 0 || !label) continue;
    out[String(Math.trunc(amt))] = label;
  }
  return Object.keys(out).length ? out : undefined;
}

function normalizeColLabels(
  raw: unknown,
): YaraneCenterReportColLabels | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const o = raw as Record<string, unknown>;
  const nationalId = String(o.nationalId || "").trim();
  const account = String(o.account || "").trim();
  const licenseNature = String(o.licenseNature || "").trim();
  if (!nationalId && !account && !licenseNature) return undefined;
  return {
    ...(nationalId ? { nationalId } : {}),
    ...(account ? { account } : {}),
    ...(licenseNature ? { licenseNature } : {}),
  };
}

function normalizeFormat(
  raw: Partial<YaraneCenterReportFormat> | null | undefined,
): YaraneCenterReportFormat | null {
  if (!raw || typeof raw !== "object") return null;
  const id = String(raw.id || "").trim();
  if (!id) return null;
  const supplyLocationIds = [
    ...new Set(
      (Array.isArray(raw.supplyLocationIds) ? raw.supplyLocationIds : [])
        .map(Number)
        .filter((n) => Number.isFinite(n) && n > 0),
    ),
  ].sort((a, b) => a - b);
  const fixedBands = [
    ...new Set(
      (Array.isArray(raw.fixedBands) ? raw.fixedBands : [])
        .map(Number)
        .filter((n) => Number.isFinite(n) && n > 0),
    ),
  ].sort((a, b) => a - b);
  const bandLabels = normalizeBandLabels(raw.bandLabels);
  const colLabels = normalizeColLabels(raw.colLabels);
  return {
    id,
    titleTemplate:
      String(raw.titleTemplate || "").trim() ||
      "گزارش مراکز {month}",
    supplyLocationIds,
    fixedBands,
    includeDynamicBands: raw.includeDynamicBands !== false,
    ...(bandLabels ? { bandLabels } : {}),
    ...(colLabels ? { colLabels } : {}),
  };
}

export async function loadYaraneCenterReportFormats(): Promise<YaraneCenterReportFormatsFile> {
  try {
    const raw = await fs.readFile(DATA_FILE, "utf8");
    const parsed = JSON.parse(raw) as YaraneCenterReportFormatsFile;
    const formats = (Array.isArray(parsed.formats) ? parsed.formats : [])
      .map((f) => normalizeFormat(f))
      .filter((f): f is YaraneCenterReportFormat => !!f);
    if (!formats.length) {
      return { formats: DEFAULT_YARANE_CENTER_REPORT_FORMATS };
    }
    return {
      formats,
      updatedAt: parsed.updatedAt,
      updatedBy: parsed.updatedBy,
    };
  } catch {
    return { formats: DEFAULT_YARANE_CENTER_REPORT_FORMATS };
  }
}

export async function saveYaraneCenterReportFormats(
  formats: YaraneCenterReportFormat[],
  updatedBy?: string,
): Promise<YaraneCenterReportFormatsFile> {
  const normalized = formats
    .map((f) => normalizeFormat(f))
    .filter((f): f is YaraneCenterReportFormat => !!f);
  const payload: YaraneCenterReportFormatsFile = {
    formats: normalized.length
      ? normalized
      : DEFAULT_YARANE_CENTER_REPORT_FORMATS,
    updatedAt: new Date().toISOString(),
    updatedBy: updatedBy || undefined,
  };
  await fs.mkdir(path.dirname(DATA_FILE), { recursive: true });
  await fs.writeFile(DATA_FILE, JSON.stringify(payload, null, 2), "utf8");
  return payload;
}

/** First format whose supply set intersects the txn supplies. */
export function matchYaraneCenterReportFormat(
  formats: YaraneCenterReportFormat[],
  supplyIds: number[],
): YaraneCenterReportFormat | null {
  const set = new Set(supplyIds.filter((n) => n > 0));
  if (!set.size) return null;
  for (const f of formats) {
    if (f.supplyLocationIds.some((id) => set.has(id))) return f;
  }
  return null;
}
