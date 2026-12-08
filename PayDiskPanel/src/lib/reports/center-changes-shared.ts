/** Shared types/labels for centers change report (safe for client components). */

export type CenterChangeKind =
  | "added"
  | "deleted"
  | "updated"
  | "unchanged";

export type FieldChange = {
  field: string;
  oldValue: string | null;
  newValue: string | null;
};

export type CenterChangeRow = {
  kind: CenterChangeKind;
  CenterId: number;
  CenterTitle: string;
  changedFields: string[];
  changes: FieldChange[];
  current: Record<string, unknown> | null;
  previous: Record<string, unknown> | null;
};

export type CenterSnapshotMeta = {
  id: number;
  /** Monotonic version number (1, 2, 3…) for the snapshot chain */
  version: number;
  takenAt: string;
  sourceHost: string;
  sourceDatabase: string;
  sourceTarget: string | null;
  takenBy: string | null;
  rowCount: number;
  note: string | null;
};

/** `live` = current dbo.Center; otherwise a saved snapshot id */
export type CenterCompareRef = number | "live";

export const CENTER_FIELD_TITLES_FA: Record<string, string> = {
  CenterId: "شناسه",
  CenterTitle: "عنوان مرکز",
  IsEnabled: "فعال",
  Address: "آدرس",
  Email: "ایمیل",
  PostalCode: "کد پستی",
  Tel: "تلفن",
  CityID: "شهر",
  ParentCenterId: "مرکز والد",
  IsNonGovermental: "غیردولتی",
  NationalId: "شناسه ملی",
  Account: "حساب",
  BankId: "بانک",
  IBN: "شبا",
  CenterTypeId: "نوع مرکز",
  CenterCatagoryId: "دسته",
  CenterSubCatagoryId: "زیردسته",
  CenterOwningTypeId: "مالکیت",
  RegistrationNumber: "شماره ثبت",
  HierachicalPath: "مسیر سلسله‌مراتبی",
  AccountIsVerfied: "تایید حساب",
  IsPersonal: "شخصی",
  Rate: "رتبه",
};

/** Default page size for centers table (matches other panels). */
export const CENTER_CHANGES_PAGE_SIZE = 10;

/**
 * Baseline snapshot for “changes since YYYY-MM-DD”:
 * latest snapshot taken before local midnight of that day; else oldest snapshot.
 * `versions` should be newest-first.
 */
export function pickBaselineSnapshotForSince(
  versions: CenterSnapshotMeta[],
  sinceYmd: string,
): CenterSnapshotMeta | null {
  if (!versions.length) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(sinceYmd)) return versions[0] || null;
  const start = new Date(`${sinceYmd}T00:00:00`);
  if (Number.isNaN(start.getTime())) return versions[0] || null;
  const before = versions.filter((v) => {
    const t = new Date(v.takenAt).getTime();
    return Number.isFinite(t) && t < start.getTime();
  });
  if (before.length) return before[0]!;
  // Only snapshots on/after the day — use oldest so later changes still show
  return versions[versions.length - 1] || null;
}
