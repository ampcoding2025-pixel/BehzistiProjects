"use client";

import { useEffect, useMemo, useState } from "react";
import { PersianDatePicker } from "@/components/PersianDatePicker";
import { UiSelect } from "@/components/UiSelect";
import {
  DEFAULT_CENTER_FILTERS,
  centerFiltersActiveCount,
  todayIsoYmd,
  type CenterListFilters,
  type TriFilter,
} from "@/lib/reports/center-filters";

const ENABLED_OPTIONS = [
  { value: "yes", label: "فقط فعال" },
  { value: "no", label: "فقط غیرفعال" },
  { value: "", label: "همه (فعال و غیرفعال)" },
];

const HAS_OPTIONS = [
  { value: "", label: "همه" },
  { value: "yes", label: "دارد" },
  { value: "no", label: "ندارد" },
];

/** Empty = full table browse; otherwise version-diff kind. */
const CHANGE_KIND_OPTIONS = [
  { value: "", label: "همه مراکز" },
  { value: "all", label: "همه تغییرات" },
  { value: "added", label: "افزوده" },
  { value: "updated", label: "ویرایش‌شده" },
  { value: "deleted", label: "حذف‌شده" },
];

export type CenterChangeKindFilter = "" | "all" | "added" | "updated" | "deleted";

export function CenterFilterBar({
  value,
  onChange,
  onApply,
  changeKind = "",
  onChangeKind,
  disabled,
}: {
  value: CenterListFilters;
  onChange: (next: CenterListFilters) => void;
  onApply: (next?: CenterListFilters) => void;
  /** Empty = browse table; otherwise version-diff kind filter. */
  changeKind?: CenterChangeKindFilter;
  onChangeKind?: (next: CenterChangeKindFilter) => void;
  disabled?: boolean;
}) {
  const activeCount = useMemo(() => {
    const { q: _q, ...rest } = value;
    void _q;
    return centerFiltersActiveCount({ ...rest, q: "" });
  }, [value]);

  const [provinces, setProvinces] = useState<
    Array<{ id: number; title: string }>
  >([]);
  const [cities, setCities] = useState<
    Array<{ id: number; title: string; provinceId: number }>
  >([]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/reports/center-changes?action=meta");
        const data = await res.json().catch(() => ({}));
        if (cancelled || !res.ok || !data.ok) return;
        setProvinces(data.provinces || []);
      } catch {
        /* ignore */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const pid = value.provinceId ? Number(value.provinceId) : null;
    const qs =
      pid != null && Number.isFinite(pid)
        ? `?action=meta&provinceId=${pid}`
        : "?action=meta";
    (async () => {
      try {
        const res = await fetch(`/api/reports/center-changes${qs}`);
        const data = await res.json().catch(() => ({}));
        if (cancelled || !res.ok || !data.ok) return;
        setCities(data.cities || []);
      } catch {
        /* ignore */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [value.provinceId]);

  const provinceOptions = useMemo(
    () => [
      { value: "", label: "همه استان‌ها" },
      ...provinces.map((p) => ({
        value: String(p.id),
        label: p.title,
      })),
    ],
    [provinces],
  );

  const cityOptions = useMemo(
    () => [
      { value: "", label: "همه شهرها" },
      ...cities.map((c) => ({
        value: String(c.id),
        label: c.title,
      })),
    ],
    [cities],
  );

  return (
    <div className="txn-filter">
      {activeCount > 0 || changeKind ? (
        <div className="text-[10px] text-[var(--ink-soft)] mb-1">
          {(activeCount + (changeKind ? 1 : 0)).toLocaleString("fa-IR")} فیلتر
          فعال
        </div>
      ) : null}

      <PersianDatePicker
        id="center-filter-since"
        label="از تاریخ"
        value={value.changedSince}
        disabled={disabled}
        allowClear
        onChange={(v) => {
          const next = { ...value, changedSince: v };
          onChange(next);
          onApply(next);
        }}
      />

      {onChangeKind ? (
        <div className="field">
          <label htmlFor="center-filter-change-kind">نوع تغییر</label>
          <UiSelect
            id="center-filter-change-kind"
            value={changeKind}
            disabled={disabled}
            searchable
            searchPlaceholder="جستجوی نوع…"
            options={CHANGE_KIND_OPTIONS}
            onChange={(v) => onChangeKind(v as CenterChangeKindFilter)}
          />
        </div>
      ) : null}

      <div className="field">
        <label htmlFor="center-filter-enabled">وضعیت مرکز</label>
        <UiSelect
          id="center-filter-enabled"
          value={value.isEnabled}
          disabled={disabled}
          searchable
          searchPlaceholder="جستجوی وضعیت…"
          options={ENABLED_OPTIONS}
          onChange={(v) => {
            const next = { ...value, isEnabled: v as TriFilter };
            onChange(next);
            onApply(next);
          }}
        />
      </div>

      <div className="field">
        <label htmlFor="center-filter-province">استان</label>
        <UiSelect
          id="center-filter-province"
          value={value.provinceId}
          disabled={disabled}
          searchable
          searchPlaceholder="جستجوی استان…"
          options={provinceOptions}
          onChange={(v) => {
            const next = { ...value, provinceId: v, cityId: "" };
            onChange(next);
            onApply(next);
          }}
        />
      </div>

      <div className="field">
        <label htmlFor="center-filter-city">شهر</label>
        <UiSelect
          id="center-filter-city"
          value={value.cityId}
          disabled={disabled}
          searchable
          searchPlaceholder="جستجوی شهر…"
          options={cityOptions}
          onChange={(v) => {
            const next = { ...value, cityId: v };
            onChange(next);
            onApply(next);
          }}
        />
      </div>

      <div className="field">
        <label htmlFor="center-filter-ibn">شبا</label>
        <UiSelect
          id="center-filter-ibn"
          value={value.hasIbn}
          disabled={disabled}
          searchable
          options={HAS_OPTIONS}
          onChange={(v) => {
            const next = { ...value, hasIbn: v as TriFilter };
            onChange(next);
            onApply(next);
          }}
        />
      </div>

      <div className="field">
        <label htmlFor="center-filter-nid">شناسه ملی</label>
        <UiSelect
          id="center-filter-nid"
          value={value.hasNationalId}
          disabled={disabled}
          searchable
          options={HAS_OPTIONS}
          onChange={(v) => {
            const next = { ...value, hasNationalId: v as TriFilter };
            onChange(next);
            onApply(next);
          }}
        />
      </div>

      <div className="field">
        <label htmlFor="center-filter-account">شماره حساب</label>
        <UiSelect
          id="center-filter-account"
          value={value.hasAccount}
          disabled={disabled}
          searchable
          options={HAS_OPTIONS}
          onChange={(v) => {
            const next = { ...value, hasAccount: v as TriFilter };
            onChange(next);
            onApply(next);
          }}
        />
      </div>

      <div className="txn-filter__actions">
        <button
          type="button"
          className="btn btn-ghost"
          disabled={disabled}
          onClick={() => {
            const next = {
              ...DEFAULT_CENTER_FILTERS,
              q: value.q,
              changedSince: todayIsoYmd(),
            };
            onChange(next);
            onApply(next);
            onChangeKind?.("all");
          }}
        >
          بازنشانی (امروز · فقط فعال)
        </button>
      </div>
    </div>
  );
}
