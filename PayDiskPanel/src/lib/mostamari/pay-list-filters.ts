/** Client-safe pay-list filter values (step 8 approve). */

export type MostamariPayScope = "all" | "pay" | "hold";

export type MostamariPayListFilters = {
  payScope: MostamariPayScope;
  NIDMadadjo: string;
  BirthDate: string;
  FirstName: string;
  LastName: string;
  /** "" | "1" | "0" */
  IsIranian: string;
  Bank: string;
  ProvinceTitle: string;
  CityTitle: string;
  CenterTitle: string;
  AccountNumber: string;
  sheba: string;
  NIDSahebHesab: string;
  Money: string;
  Marhale: string;
  mobile: string;
  madadjotype: string;
  khanevar_dim: string;
  PersonId: string;
};

export const EMPTY_MOSTAMARI_PAY_FILTERS: MostamariPayListFilters = {
  payScope: "all",
  NIDMadadjo: "",
  BirthDate: "",
  FirstName: "",
  LastName: "",
  IsIranian: "",
  Bank: "",
  ProvinceTitle: "",
  CityTitle: "",
  CenterTitle: "",
  AccountNumber: "",
  sheba: "",
  NIDSahebHesab: "",
  Money: "",
  Marhale: "",
  mobile: "",
  madadjotype: "",
  khanevar_dim: "",
  PersonId: "",
};

/** Text / select fields shown in the aside (excluding payScope + BirthDate picker). */
export const MOSTAMARI_PAY_FILTER_FIELDS = [
  { key: "NIDMadadjo", label: "کد ملی مددجو", placeholder: "مثلاً 001…", dir: "ltr" },
  { key: "FirstName", label: "نام", placeholder: "نام" },
  { key: "LastName", label: "نام خانوادگی", placeholder: "نام خانوادگی" },
  { key: "Bank", label: "بانک", placeholder: "رفاه کارگران" },
  { key: "ProvinceTitle", label: "استان", placeholder: "استان" },
  { key: "CityTitle", label: "شهر", placeholder: "شهر" },
  { key: "CenterTitle", label: "مرکز", placeholder: "مرکز" },
  { key: "AccountNumber", label: "شماره حساب", placeholder: "حساب", dir: "ltr" },
  { key: "sheba", label: "شبا", placeholder: "IR…", dir: "ltr" },
  {
    key: "NIDSahebHesab",
    label: "کد ملی صاحب حساب (ReceiverNID)",
    placeholder: "کد ملی صاحب حساب",
    dir: "ltr",
  },
  { key: "Money", label: "مبلغ", placeholder: "مبلغ", dir: "ltr" },
  { key: "Marhale", label: "مرحله", placeholder: "مثلاً آذر1405" },
  { key: "mobile", label: "موبایل", placeholder: "09…", dir: "ltr" },
  { key: "madadjotype", label: "نوع مددجو", placeholder: "SupplyLocationId", dir: "ltr" },
  { key: "khanevar_dim", label: "بعد خانوار", placeholder: "بعد خانوار", dir: "ltr" },
  { key: "PersonId", label: "شناسه شخص", placeholder: "PersonId", dir: "ltr" },
] as const satisfies ReadonlyArray<{
  key: keyof MostamariPayListFilters;
  label: string;
  placeholder: string;
  dir?: "ltr" | "rtl";
}>;

export function mostamariPayFiltersActiveCount(
  f: MostamariPayListFilters,
): number {
  let n = 0;
  if (f.payScope !== "all") n += 1;
  if (f.BirthDate.trim()) n += 1;
  if (f.IsIranian === "1" || f.IsIranian === "0") n += 1;
  for (const field of MOSTAMARI_PAY_FILTER_FIELDS) {
    if (String(f[field.key] || "").trim()) n += 1;
  }
  return n;
}

export function mostamariPayFiltersToParams(
  f: MostamariPayListFilters,
  extra?: Record<string, string>,
): URLSearchParams {
  const p = new URLSearchParams(extra);
  p.set("payScope", f.payScope);
  if (f.NIDMadadjo.trim()) p.set("nid", f.NIDMadadjo.trim());
  if (f.BirthDate.trim()) p.set("birthDate", f.BirthDate.trim());
  if (f.FirstName.trim()) p.set("firstName", f.FirstName.trim());
  if (f.LastName.trim()) p.set("lastName", f.LastName.trim());
  if (f.IsIranian === "1" || f.IsIranian === "0") p.set("isIranian", f.IsIranian);
  if (f.Bank.trim()) p.set("bank", f.Bank.trim());
  if (f.ProvinceTitle.trim()) p.set("province", f.ProvinceTitle.trim());
  if (f.CityTitle.trim()) p.set("city", f.CityTitle.trim());
  if (f.CenterTitle.trim()) p.set("center", f.CenterTitle.trim());
  if (f.AccountNumber.trim()) p.set("accountNumber", f.AccountNumber.trim());
  if (f.sheba.trim()) p.set("sheba", f.sheba.trim());
  if (f.NIDSahebHesab.trim()) p.set("receiverNid", f.NIDSahebHesab.trim());
  if (f.Money.trim()) p.set("money", f.Money.trim());
  if (f.Marhale.trim()) p.set("marhaleFilter", f.Marhale.trim());
  if (f.mobile.trim()) p.set("mobile", f.mobile.trim());
  if (f.madadjotype.trim()) p.set("madadjotype", f.madadjotype.trim());
  if (f.khanevar_dim.trim()) p.set("khanevarDim", f.khanevar_dim.trim());
  if (f.PersonId.trim()) p.set("personId", f.PersonId.trim());
  return p;
}

export function mostamariPayFiltersFromSearchParams(
  sp: URLSearchParams | { get(name: string): string | null },
): Partial<MostamariPayListFilters> {
  const payScopeRaw = (sp.get("payScope") || "all").toLowerCase();
  const payScope: MostamariPayScope =
    payScopeRaw === "pay" || payScopeRaw === "hold" ? payScopeRaw : "all";
  const isIranianRaw = sp.get("isIranian") || "";
  return {
    payScope,
    NIDMadadjo: sp.get("nid") || "",
    BirthDate: sp.get("birthDate") || "",
    FirstName: sp.get("firstName") || "",
    LastName: sp.get("lastName") || "",
    IsIranian: isIranianRaw === "1" || isIranianRaw === "0" ? isIranianRaw : "",
    Bank: sp.get("bank") || "",
    ProvinceTitle: sp.get("province") || "",
    CityTitle: sp.get("city") || "",
    CenterTitle: sp.get("center") || "",
    AccountNumber: sp.get("accountNumber") || "",
    sheba: sp.get("sheba") || "",
    NIDSahebHesab: sp.get("receiverNid") || "",
    Money: sp.get("money") || "",
    Marhale: sp.get("marhaleFilter") || "",
    mobile: sp.get("mobile") || "",
    madadjotype: sp.get("madadjotype") || "",
    khanevar_dim: sp.get("khanevarDim") || "",
    PersonId: sp.get("personId") || "",
  };
}
