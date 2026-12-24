"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

const POLL_MS = 10000;
const SEEN_KEY = "paydisk.desktopNotes.v1";
const CHANGE_EVENT = "paydisk-notifications";

type NoteItem = {
  id: number;
  title: string;
  readAt: string | null;
};

type NotePayload = {
  unread: number;
  items: NoteItem[];
};

function readSeen(): Set<number> {
  try {
    const raw = window.sessionStorage.getItem(SEEN_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    if (!Array.isArray(parsed)) return new Set();
    return new Set(
      parsed.map((id) => Math.trunc(Number(id))).filter((id) => id > 0),
    );
  } catch {
    return new Set();
  }
}

function writeSeen(ids: Set<number>) {
  try {
    window.sessionStorage.setItem(SEEN_KEY, JSON.stringify([...ids].slice(-200)));
  } catch {
    /* ignore quota / private mode */
  }
}

export function publishPanelNotifications(payload: NotePayload) {
  window.dispatchEvent(new CustomEvent(CHANGE_EVENT, { detail: payload }));
}

async function loadOwnNotifications(): Promise<NotePayload | null> {
  const res = await fetch("/api/notifications");
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.ok) return null;
  return {
    unread: Number(data.unread || 0),
    items: Array.isArray(data.items) ? data.items : [],
  };
}

async function ensureDesktopPermission(): Promise<boolean> {
  if (typeof window === "undefined" || !("Notification" in window)) return false;
  if (Notification.permission === "granted") return true;
  if (Notification.permission === "denied") return false;
  try {
    const result = await Notification.requestPermission();
    return result === "granted";
  } catch {
    return false;
  }
}

function showDesktopNotes(items: NoteItem[]) {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  const fresh = items.filter((item) => !item.readAt).slice(0, 3);
  for (const item of fresh) {
    const note = new Notification("اعلان پنل دیسکت", {
      body: item.title,
      tag: `paydisk-note-${item.id}`,
      dir: "rtl",
      lang: "fa",
    });
    note.onclick = () => {
      window.focus();
      window.location.assign("/notifications");
      note.close();
    };
  }
}

export function useUnreadNoteCount() {
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const apply = (payload: NotePayload | null) => {
      if (!cancelled && payload) setUnread(payload.unread);
    };
    const onChange = (event: Event) => {
      apply((event as CustomEvent<NotePayload>).detail || null);
    };
    window.addEventListener(CHANGE_EVENT, onChange);
    void loadOwnNotifications()
      .then(apply)
      .catch(() => undefined);
    return () => {
      cancelled = true;
      window.removeEventListener(CHANGE_EVENT, onChange);
    };
  }, []);

  return unread;
}

export function HeaderNotifications() {
  const [unread, setUnread] = useState(0);

  const refresh = useCallback(async (opts?: { desktop?: boolean }) => {
    const payload = await loadOwnNotifications();
    if (!payload) return;
    setUnread(payload.unread);
    publishPanelNotifications(payload);
    if (!opts?.desktop) return;
    if (!("Notification" in window) || Notification.permission !== "granted") return;
    const seen = readSeen();
    const incoming = payload.items.filter(
      (item) => !item.readAt && !seen.has(Number(item.id)),
    );
    if (!incoming.length) return;
    for (const item of incoming) seen.add(Number(item.id));
    writeSeen(seen);
    showDesktopNotes(incoming);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const tick = (desktop: boolean) => {
      if (cancelled) return;
      void refresh({ desktop }).catch(() => undefined);
    };
    void ensureDesktopPermission().finally(() => tick(true));
    const timer = window.setInterval(() => tick(true), POLL_MS);
    const onFocus = () => tick(true);
    const onVisible = () => {
      if (document.visibilityState === "visible") tick(true);
    };
    const onChange = (event: Event) => {
      const detail = (event as CustomEvent<NotePayload>).detail;
      if (detail && typeof detail.unread === "number") setUnread(detail.unread);
    };
    const onGesture = () => {
      void ensureDesktopPermission().then((ok) => {
        if (ok) tick(true);
      });
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener(CHANGE_EVENT, onChange);
    window.addEventListener("pointerdown", onGesture, { once: true });
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener(CHANGE_EVENT, onChange);
      window.removeEventListener("pointerdown", onGesture);
    };
  }, [refresh]);

  const label =
    unread > 0
      ? `اعلان‌ها، ${unread.toLocaleString("fa-IR")} خوانده‌نشده`
      : "اعلان‌ها";

  return (
    <Link
      href="/notifications"
      className="relative inline-flex h-9 w-9 items-center justify-center rounded-full border border-[var(--line)] bg-white text-[var(--ink)] hover:bg-[var(--paper-2)]"
      title={label}
      aria-label={label}
      onClick={() => {
        void ensureDesktopPermission();
      }}
    >
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M6 9a6 6 0 1 1 12 0c0 4 1.5 5.5 1.5 5.5H4.5S6 13 6 9" />
        <path d="M10 18a2 2 0 0 0 4 0" />
      </svg>
      {unread > 0 ? (
        <span className="absolute -top-1 -left-1 min-w-[1.15rem] h-[1.15rem] px-1 rounded-full bg-[#d32f2f] text-white text-[10px] leading-[1.15rem] text-center font-semibold">
          {unread > 99 ? "۹۹+" : unread.toLocaleString("fa-IR")}
        </span>
      ) : null}
    </Link>
  );
}
