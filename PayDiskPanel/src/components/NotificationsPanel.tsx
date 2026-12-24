"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { publishPanelNotifications } from "@/components/HeaderNotifications";
import { LoadingBlock } from "@/components/LoadingSpinner";

type Item = {
  id: number;
  family: "yarane" | "mostamari";
  transactionId: number;
  title: string;
  actor: string | null;
  at: string;
  readAt: string | null;
};

function whenFa(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("fa-IR");
}

function txnHref(item: Item) {
  return item.family === "mostamari"
    ? `/request/new?family=mostamari&trId=${item.transactionId}`
    : `/request/new?trId=${item.transactionId}`;
}

export function NotificationsPanel() {
  const router = useRouter();
  const params = useSearchParams();
  const forUser = (params.get("username") || "").trim();
  const [items, setItems] = useState<Item[]>([]);
  const [unread, setUnread] = useState(0);
  const [username, setUsername] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const query = forUser ? `?username=${encodeURIComponent(forUser)}` : "";
      const res = await fetch(`/api/notifications${query}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setError(data.message || "خواندن اعلان‌ها ناموفق");
        setItems([]);
        return;
      }
      setUsername(String(data.username || ""));
      setUnread(Number(data.unread || 0));
      const nextItems = Array.isArray(data.items) ? data.items : [];
      setItems(nextItems);
      if (!forUser) {
        publishPanelNotifications({
          unread: Number(data.unread || 0),
          items: nextItems,
        });
      }
    } catch {
      setError("خطای شبکه در خواندن اعلان‌ها");
    } finally {
      setLoading(false);
    }
  }, [forUser]);

  useEffect(() => {
    void load();
  }, [load]);

  async function markAllRead() {
    const res = await fetch("/api/notifications", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(forUser ? { username: forUser } : {}),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      setError(data.message || "ثبت خواندن ناموفق");
      return;
    }
    setUnread(Number(data.unread || 0));
    setItems((prev) => {
      const next = prev.map((item) => ({
        ...item,
        readAt: item.readAt || new Date().toISOString(),
      }));
      if (!forUser) {
        publishPanelNotifications({ unread: Number(data.unread || 0), items: next });
      }
      return next;
    });
  }

  async function openNotification(item: Item) {
    if (!item.readAt) {
      const res = await fetch("/api/notifications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          forUser ? { username: forUser, ids: [item.id] } : { ids: [item.id] },
        ),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        const readAt = new Date().toISOString();
        setUnread(Number(data.unread || 0));
        setItems((prev) => {
          const next = prev.map((row) =>
            row.id === item.id ? { ...row, readAt: row.readAt || readAt } : row,
          );
          if (!forUser) {
            publishPanelNotifications({
              unread: Number(data.unread || 0),
              items: next,
            });
          }
          return next;
        });
      }
    }
    router.push(txnHref(item));
  }

  if (loading) return <LoadingBlock label="بارگذاری اعلان‌ها…" />;

  return (
    <div className="panel p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold">اعلان‌ها</h2>
          <p className="text-xs text-[var(--ink-soft)] leading-6">
            وقتی مرحله تراکنش عوض شود، اگر آن مرحله به کاربر واگذار شده باشد اینجا خبر می‌آید.
            {username ? ` · ${username}` : ""}
            {unread ? ` · ${unread.toLocaleString("fa-IR")} خوانده‌نشده` : ""}
          </p>
        </div>
        <button
          type="button"
          className="btn btn-ghost text-xs"
          disabled={!unread}
          onClick={() => void markAllRead()}
        >
          همه خوانده شد
        </button>
      </div>
      {error ? <div className="text-xs text-[var(--bad)]">{error}</div> : null}
      {items.length === 0 ? (
        <p className="text-sm text-[var(--ink-soft)] leading-6">اعلانی نیست.</p>
      ) : (
        <ul className="space-y-2">
          {items.map((item) => (
            <li
              key={item.id}
              className={`rounded-xl border px-3 py-2 ${
                item.readAt
                  ? "border-[var(--line)] bg-white"
                  : "border-[var(--brand)]/30 bg-[#e8f6f4]"
              }`}
            >
              <button
                type="button"
                className="block w-full text-right text-sm leading-6"
                onClick={() => void openNotification(item)}
              >
                {item.title}
              </button>
              <div className="text-[11px] text-[var(--ink-soft)] mt-1">
                {whenFa(item.at)}
                {item.actor ? ` · ${item.actor}` : ""}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
