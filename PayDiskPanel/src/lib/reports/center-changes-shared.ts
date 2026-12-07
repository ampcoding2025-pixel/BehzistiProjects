/** Shared types/labels for centers change report (safe for client components). */

export type CenterChangeKind = "added" | "deleted" | "updated";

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
  takenAt: string;
  sourceHost: string;
  sourceDatabase: string;
  sourceTarget: string | null;
  takenBy: string | null;
  rowCount: number;
  note: string | null;
};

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
