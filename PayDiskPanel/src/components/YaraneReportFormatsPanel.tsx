"use client";

import { useCallback, useEffect, useState } from "react";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import type { YaraneCenterReportFormat } from "@/lib/yarane/center-report-formats";

function bandsToText(bands: number[]) {
  return bands.map((n) => n.toLocaleString("en-US")).join(", ");
}

function parseBands(text: string): number[] {
  return [
    ...new Set(
      text
        .split(/[,،\s]+/)
        .map((s) => Number(String(s).replace(/,/g, "")))
        .filter((n) => Number.isFinite(n) && n > 0),
    ),
  ].sort((a, b) => a - b);
}

function parseSupplyIds(text: string): number[] {
  return [
    ...new Set(
      text
        .split(/[,،\s]+/)
        .map((s) => Number(s))
        .filter((n) => Number.isFinite(n) && n > 0),
    ),
  ].sort((a, b) => a - b);
}

/** Admin: map supply ids → center pivot report title / bands. */
export function YaraneReportFormatsPanel() {
  const [formats, setFormats] = useState<YaraneCenterReportFormat[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/settings/yarane-report-formats");
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.message || "خواندن فرمت‌ها ناموفق");
        return;
      }
      setFormats(Array.isArray(data.formats) ? data.formats : []);
    } catch {
      setError("خطای شبکه");
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function save() {
    setBusy(true);
    setError(null);
    setMsg(null);
    try {
      const res = await fetch("/api/settings/yarane-report-formats", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ formats }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.message || "ذخیره ناموفق");
        return;
      }
      setFormats(Array.isArray(data.formats) ? data.formats : formats);
      setMsg(data.message || "ذخیره شد");
    } catch {
      setError("خطای شبکه");
    } finally {
      setBusy(false);
    }
  }

  function updateAt(
    index: number,
    patch: Partial<YaraneCenterReportFormat> & {
      supplyText?: string;
      bandsText?: string;
    },
  ) {
    setFormats((prev) =>
      prev.map((f, i) => {
        if (i !== index) return f;
        const next = { ...f };
        if (patch.id != null) next.id = patch.id;
        if (patch.titleTemplate != null) next.titleTemplate = patch.titleTemplate;
        if (patch.includeDynamicBands != null) {
          next.includeDynamicBands = patch.includeDynamicBands;
        }
        if (patch.supplyText != null) {
          next.supplyLocationIds = parseSupplyIds(patch.supplyText);
        }
        if (patch.bandsText != null) {
          next.fixedBands = parseBands(patch.bandsText);
        }
        if ("bandLabels" in patch) {
          next.bandLabels = patch.bandLabels;
        }
        return next;
      }),
    );
  }

  return (
    <div className="panel p-5 space-y-4">
      <div>
        <h2 className="font-[family-name:var(--font-display)] text-xl">
          فرم بودجه (گزارش مراکز)
        </h2>
        <p className="text-sm text-[var(--ink-soft)] leading-7 mt-1">
          برای محل‌های تأمین مشخص، «فرم بودجه» در مرحله گزارش پیش‌نویس و در دانلود
          دیسکت (اکسل) در دسترس است. در عنوان از{" "}
          <code dir="ltr">{"{month}"}</code> برای ماه شمسی تراکنش استفاده کنید.
        </p>
      </div>

      {error ? (
        <div className="rounded-xl bg-[#fde8e8] text-[var(--bad)] px-4 py-3 text-sm">
          {error}
        </div>
      ) : null}
      {msg && !error ? (
        <div className="text-xs text-[var(--brand)]">{msg}</div>
      ) : null}

      {formats.map((f, i) => (
        <div
          key={`${f.id}-${i}`}
          className="rounded-xl border border-[var(--line)] p-4 space-y-3"
        >
          <div className="grid sm:grid-cols-2 gap-3">
            <label className="field">
              <span>شناسه فرمت</span>
              <input
                className="rounded-lg border border-[var(--line)] px-3 py-2 bg-white"
                dir="ltr"
                value={f.id}
                onChange={(e) => updateAt(i, { id: e.target.value })}
              />
            </label>
            <label className="field">
              <span>کدهای محل تأمین (با ویرگول)</span>
              <input
                className="rounded-lg border border-[var(--line)] px-3 py-2 bg-white"
                dir="ltr"
                value={f.supplyLocationIds.join(", ")}
                onChange={(e) => updateAt(i, { supplyText: e.target.value })}
                placeholder="104, 106, 108, 110"
              />
            </label>
          </div>
          <label className="field">
            <span>عنوان گزارش</span>
            <input
              className="rounded-lg border border-[var(--line)] px-3 py-2 bg-white w-full"
              value={f.titleTemplate}
              onChange={(e) => updateAt(i, { titleTemplate: e.target.value })}
            />
          </label>
          <label className="field">
            <span>مبالغ ثابت باند (ریال، با ویرگول)</span>
            <input
              className="rounded-lg border border-[var(--line)] px-3 py-2 bg-white w-full"
              dir="ltr"
              value={bandsToText(f.fixedBands)}
              onChange={(e) => updateAt(i, { bandsText: e.target.value })}
              placeholder="100000000, 120000000, 135000000, 150000000"
            />
          </label>
          <label className="field">
            <span>برچسب باندها (اختیاری، مثل ۶۰۰۰۰۰=مراکز درجه ۳)</span>
            <input
              className="rounded-lg border border-[var(--line)] px-3 py-2 bg-white w-full"
              value={Object.entries(f.bandLabels || {})
                .map(([k, v]) => `${k}=${v}`)
                .join("؛ ")}
              onChange={(e) => {
                const next: Record<string, string> = {};
                for (const part of e.target.value.split(/[;؛\n]+/)) {
                  const idx = part.indexOf("=");
                  if (idx <= 0) continue;
                  const amt = Number(
                    part.slice(0, idx).trim().replace(/,/g, ""),
                  );
                  const label = part.slice(idx + 1).trim();
                  if (!Number.isFinite(amt) || amt <= 0 || !label) continue;
                  next[String(Math.trunc(amt))] = label;
                }
                updateAt(i, {
                  bandLabels: Object.keys(next).length ? next : undefined,
                });
              }}
              placeholder="600000=مراکز درجه ۳؛ 700000=مراکز درجه ۲؛ 800000=مراکز درجه ۱"
            />
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={f.includeDynamicBands}
              onChange={(e) =>
                updateAt(i, { includeDynamicBands: e.target.checked })
              }
            />
            افزودن مبالغی که در محاسبه هست ولی در لیست ثابت نیست
          </label>
          <button
            type="button"
            className="btn btn-ghost text-[var(--bad)] text-xs"
            onClick={() =>
              setFormats((prev) => prev.filter((_, idx) => idx !== i))
            }
          >
            حذف این فرمت
          </button>
        </div>
      ))}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="btn btn-ghost"
          disabled={busy}
          onClick={() =>
            setFormats((prev) => [
              ...prev,
              {
                id: `format-${prev.length + 1}`,
                titleTemplate: "گزارش مراکز {month}",
                supplyLocationIds: [],
                fixedBands: [],
                includeDynamicBands: true,
              },
            ])
          }
        >
          فرمت جدید
        </button>
        <button
          type="button"
          className="btn btn-ghost"
          disabled={busy}
          onClick={() => void load()}
        >
          {busy ? <LoadingSpinner size="sm" inline /> : null}
          بارگذاری مجدد
        </button>
        <button
          type="button"
          className="btn btn-primary"
          disabled={busy}
          onClick={() => void save()}
        >
          {busy ? <LoadingSpinner size="sm" inline /> : null}
          ذخیره
        </button>
      </div>
    </div>
  );
}
