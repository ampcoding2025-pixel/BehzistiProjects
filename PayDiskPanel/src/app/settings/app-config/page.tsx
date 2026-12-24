"use client";

import { useCallback, useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { FaDataTable } from "@/components/FaDataTable";
import { LoadingSpinner } from "@/components/LoadingSpinner";

export default function AppConfigPage() {
  const [users, setUsers] = useState<Record<string, unknown>[]>([]);
  const [secrets, setSecrets] = useState<Record<string, unknown>[]>([]);
  const [settings, setSettings] = useState<Record<string, unknown>[]>([]);
  const [mohebPartSize, setMohebPartSize] = useState(19500);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/settings/app-config");
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setError(data.message || "بارگذاری ناموفق");
        return;
      }
      setUsers((data.users || []) as Record<string, unknown>[]);
      setSecrets((data.secrets || []) as Record<string, unknown>[]);
      setSettings((data.settings || []) as Record<string, unknown>[]);
      const partRes = await fetch("/api/settings/moheb-part-size");
      const partData = await partRes.json().catch(() => ({}));
      if (partRes.ok && partData.ok && Number(partData.partSize) > 0) {
        setMohebPartSize(Math.floor(Number(partData.partSize)));
      }
    } catch {
      setError("خطای شبکه");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function saveMohebPartSize() {
    setBusy(true);
    setMsg(null);
    setError(null);
    try {
      const res = await fetch("/api/settings/moheb-part-size", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ partSize: mohebPartSize }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setError(data.message || "ذخیره اندازه پارتیشن ناموفق بود");
        return;
      }
      setMohebPartSize(Math.floor(Number(data.partSize) || mohebPartSize));
      setMsg(data.message || "ذخیره شد");
      await load();
    } catch {
      setError("خطای شبکه");
    } finally {
      setBusy(false);
    }
  }

  async function seedSecrets() {
    setBusy(true);
    setMsg(null);
    setError(null);
    try {
      const res = await fetch("/api/settings/app-config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "seed-secrets" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setError(data.message || "ناموفق");
        return;
      }
      setMsg(data.message || "انجام شد");
      await load();
    } catch {
      setError("خطای شبکه");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppShell
      crumbs={[
        { label: "پنل", href: "/" },
        { label: "تنظیمات", href: "/settings/access" },
        { label: "پیکربندی برنامه" },
      ]}
    >
      <div className="space-y-4 max-w-6xl">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="font-[family-name:var(--font-display)] text-2xl">
            پیکربندی و اسرار (دیتابیس برنامه)
          </h1>
          <button
            type="button"
            className="btn btn-ghost"
            disabled={busy || loading}
            onClick={() => void seedSecrets()}
          >
            {busy ? <LoadingSpinner size="sm" inline /> : null}
            همگام‌سازی اسرار از env
          </button>
        </div>
        <p className="text-sm text-[var(--ink-soft)] leading-7">
          کاربران، دسترسی‌ها، تنظیمات و اسرار در دیتابیس{" "}
          <span dir="ltr">PayDiskPanel @ 10.0.28.10</span> ذخیره می‌شوند. اتصال خود
          دیتابیس برنامه همچنان از env خوانده می‌شود.
        </p>
        {error ? <p className="text-sm text-[var(--bad)]">{error}</p> : null}
        {msg ? <p className="text-sm text-[var(--brand)]">{msg}</p> : null}

        <div className="panel p-5 space-y-3">
          <h2 className="font-semibold">کاربران پنل</h2>
          <FaDataTable
            columns={[
              "username",
              "displayName",
              "role",
              "localBypass",
              "hasLocalPassword",
              "hqUserId",
              "isEnabled",
              "source",
            ]}
            columnTitles={{
              username: "کاربر",
              displayName: "نام",
              role: "نقش",
              localBypass: "ورود محلی",
              hasLocalPassword: "رمز محلی",
              hqUserId: "UserID ستاد",
              isEnabled: "فعال",
              source: "منبع",
            }}
            rows={users}
            empty="کاربری نیست"
            loading={loading}
            renderCell={(col, row) => {
              if (
                col === "localBypass" ||
                col === "hasLocalPassword" ||
                col === "isEnabled"
              ) {
                return row[col] ? "بله" : "خیر";
              }
              return undefined;
            }}
          />
        </div>

        <div className="panel p-5 space-y-3">
          <h2 className="font-semibold">اسرار (رمزنگاری‌شده)</h2>
          <FaDataTable
            columns={["Key", "Configured", "UpdatedAt", "UpdatedBy", "Note"]}
            columnTitles={{
              Key: "کلید",
              Configured: "ثبت‌شده",
              UpdatedAt: "زمان",
              UpdatedBy: "توسط",
              Note: "یادداشت",
            }}
            rows={secrets}
            empty="سرّی ثبت نشده"
            loading={loading}
            renderCell={(col, row) => {
              if (col === "Configured") return Number(row.Configured) === 1 ? "بله" : "خیر";
              if (col === "UpdatedAt" && row.UpdatedAt) {
                try {
                  return new Date(String(row.UpdatedAt)).toLocaleString("fa-IR");
                } catch {
                  return String(row.UpdatedAt);
                }
              }
              return undefined;
            }}
          />
        </div>

        <div className="panel p-5 space-y-3">
          <h2 className="font-semibold">اندازه پارتیشن محب</h2>
          <p className="text-xs text-[var(--ink-soft)] leading-6">
            پیش‌فرض دانلود قالب محب. کاربران این عدد را در دانلود عوض نمی‌کنند.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="number"
              min={1}
              max={20000}
              className="w-32 rounded-lg border border-[var(--line)] px-2 py-1.5 bg-white"
              value={mohebPartSize || ""}
              onChange={(e) =>
                setMohebPartSize(Math.max(0, Math.floor(Number(e.target.value) || 0)))
              }
            />
            <button
              type="button"
              className="btn btn-primary text-xs"
              disabled={busy || mohebPartSize < 1}
              onClick={() => void saveMohebPartSize()}
            >
              ذخیره
            </button>
          </div>
        </div>

        <div className="panel p-5 space-y-3">
          <h2 className="font-semibold">تنظیمات</h2>
          <FaDataTable
            columns={["Key", "ValueJson", "UpdatedAt", "UpdatedBy"]}
            columnTitles={{
              Key: "کلید",
              ValueJson: "مقدار",
              UpdatedAt: "زمان",
              UpdatedBy: "توسط",
            }}
            rows={settings}
            empty="تنظیمی نیست"
            loading={loading}
            renderCell={(col, row) => {
              if (col === "UpdatedAt" && row.UpdatedAt) {
                try {
                  return new Date(String(row.UpdatedAt)).toLocaleString("fa-IR");
                } catch {
                  return String(row.UpdatedAt);
                }
              }
              return undefined;
            }}
          />
        </div>
      </div>
    </AppShell>
  );
}
