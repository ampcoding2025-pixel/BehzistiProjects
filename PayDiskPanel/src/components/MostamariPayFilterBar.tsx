"use client";

import { useMemo } from "react";
import { PersianDatePicker } from "@/components/PersianDatePicker";
import { UiSelect } from "@/components/UiSelect";
import {
  EMPTY_MOSTAMARI_PAY_FILTERS,
  mostamariPayFiltersActiveCount,
  type MostamariPayListFilters,
  type MostamariPayScope,
} from "@/lib/mostamari/pay-list-filters";

const PAY_SCOPE_OPTIONS = [
  { value: "all", label: "همه" },
  { value: "pay", label: "فقط پرداختی" },
  { value: "hold", label: "فقط برگشتی / عدم‌پرداخت" },
];

const IRANIAN_OPTIONS = [
  { value: "", label: "همه" },
  { value: "1", label: "ایرانی" },
  { value: "0", label: "غیر ایرانی" },
];

type TextField = {
  key: keyof MostamariPayListFilters;
  label: string;
  placeholder: string;
  dir?: "ltr";
};

const TEXT_FIELDS: TextField[] = [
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
  {
    key: "madadjotype",
    label: "نوع مددجو",
    placeholder: "SupplyLocationId",
    dir: "ltr",
  },
  {
    key: "khanevar_dim",
    label: "بعد خانوار",
    placeholder: "بعد خانوار",
    dir: "ltr",
  },
  { key: "PersonId", label: "شناسه شخص", placeholder: "PersonId", dir: "ltr" },
];

function TextInput({
  field,
  value,
  disabled,
  onChange,
}: {
  field: TextField;
  value: string;
  disabled?: boolean;
  onChange: (v: string) => void;
}) {
  return (
    <div className="field">
      <label htmlFor={`mst-pay-filter-${field.key}`}>{field.label}</label>
      <input
        id={`mst-pay-filter-${field.key}`}
        value={value}
        disabled={disabled}
        dir={field.dir}
        placeholder={field.placeholder}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

export function MostamariPayFilterBar({
  value,
  onChange,
  onApply,
  disabled,
}: {
  value: MostamariPayListFilters;
  onChange: (next: MostamariPayListFilters) => void;
  onApply: (next?: MostamariPayListFilters) => void;
  disabled?: boolean;
}) {
  const activeCount = useMemo(
    () => mostamariPayFiltersActiveCount(value),
    [value],
  );

  function patch(partial: Partial<MostamariPayListFilters>) {
    onChange({ ...value, ...partial });
  }

  const beforeIranian = TEXT_FIELDS.slice(0, 3);
  const afterIranian = TEXT_FIELDS.slice(3);

  return (
    <form
      className="txn-filter"
      onSubmit={(e) => {
        e.preventDefault();
        onApply(value);
      }}
    >
      <UiSelect
        id="mst-pay-filter-scope"
        label="نمایش"
        value={value.payScope}
        options={PAY_SCOPE_OPTIONS}
        disabled={disabled}
        onChange={(v) =>
          patch({
            payScope: (v === "pay" || v === "hold" ? v : "all") as MostamariPayScope,
          })
        }
      />

      <TextInput
        field={beforeIranian[0]!}
        value={value.NIDMadadjo}
        disabled={disabled}
        onChange={(v) => patch({ NIDMadadjo: v })}
      />

      <PersianDatePicker
        id="mst-pay-filter-birth"
        label="تاریخ تولد"
        value={value.BirthDate}
        disabled={disabled}
        onChange={(v) => patch({ BirthDate: v })}
      />

      <TextInput
        field={beforeIranian[1]!}
        value={value.FirstName}
        disabled={disabled}
        onChange={(v) => patch({ FirstName: v })}
      />
      <TextInput
        field={beforeIranian[2]!}
        value={value.LastName}
        disabled={disabled}
        onChange={(v) => patch({ LastName: v })}
      />

      <UiSelect
        id="mst-pay-filter-iranian"
        label="ایرانی"
        value={value.IsIranian}
        options={IRANIAN_OPTIONS}
        disabled={disabled}
        onChange={(v) => patch({ IsIranian: v === "1" || v === "0" ? v : "" })}
      />

      {afterIranian.map((f) => (
        <TextInput
          key={f.key}
          field={f}
          value={String(value[f.key] || "")}
          disabled={disabled}
          onChange={(v) => patch({ [f.key]: v })}
        />
      ))}

      <div className="txn-filter__actions">
        <button
          type="submit"
          className="btn btn-primary text-xs"
          disabled={disabled}
        >
          اعمال فیلتر
        </button>
        <button
          type="button"
          className="btn btn-ghost text-xs"
          disabled={disabled || activeCount === 0}
          onClick={() => {
            const cleared = { ...EMPTY_MOSTAMARI_PAY_FILTERS };
            onChange(cleared);
            onApply(cleared);
          }}
        >
          پاک کردن
          {activeCount ? ` (${activeCount.toLocaleString("fa-IR")})` : ""}
        </button>
      </div>
    </form>
  );
}
