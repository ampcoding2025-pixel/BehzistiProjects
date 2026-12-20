"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { FaDataTable } from "@/components/FaDataTable";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { UiSelect } from "@/components/UiSelect";
import { useIsAdmin } from "@/lib/auth/use-is-admin";
import { downloadRowsAsXlsx } from "@/lib/client/download-xlsx";

export type SayahMatchScope =
  | "mostamari-ibn"
  | "mostamari-pay"
  | "yarane-center";

/** Client-safe — mirrors server SayahNidMode (do not import from candidates.ts). */
type SayahNidMode = "owner" | "madadjo";

type SayahStats = {
  checked: number;
  matchCount: number;
  mismatchCount: number;
  errorCount: number;
  totalEligible: number;
  transports?: string[];
};

type SayahMismatch = {
  nationalId: string;
  legalId?: string;
  shebaId: string;
  result: {
    message: string | null;
    matched?: boolean | null;
    hasError?: boolean;
    transport?: string | null;
    errors?: Array<{ ErrorCd?: string; ErrorDsc?: string }>;
    raw?: unknown;
  };
};

function formatSayahRowDetail(r: SayahMismatch): string {
  const parts: string[] = [];
  const msg = String(r.result.message || "").trim();
  if (msg) parts.push(msg);
  const errs = Array.isArray(r.result.errors) ? r.result.errors : [];
  for (const e of errs) {
    const cd = String(e.ErrorCd || "").trim();
    const dsc = String(e.ErrorDsc || "").trim();
    const line = cd && dsc ? `${cd}: ${dsc}` : dsc || cd;
    if (line && !parts.some((p) => p.includes(line))) parts.push(line);
  }
  if (r.result.matched === false && !parts.some((p) => /عدم تطبیق|ReturnValue/i.test(p))) {
    parts.push("ReturnValue=false");
  }
  if (r.result.transport) parts.push(`مسیر=${r.result.transport}`);
  return parts.filter(Boolean).join(" · ") || "عدم تطبیق (بدون شرح سیاح)";
}

const SAYAH_NID_MODES: Array<{
  id: SayahNidMode;
  labelFa: string;
  shortFa: string;
  descFa: string;
  descAdminFa: string;
  whenFa: string;
}> = [
  {
    id: "owner",
    labelFa: "کد ملی صاحب حساب ↔ شبا",
    shortFa: "صاحب حساب",
    descFa:
      "سیاح تعلق شبا را با کد ملی صاحب حساب بررسی می‌کند. این حالت پیش‌فرض است و برای پرداخت به حساب سرپرست یا شخص ثالث مناسب است.",
    descAdminFa:
      "شناسه: کد ملی صاحب حساب.",
    whenFa:
      "وقتی شبا متعلق به فردی غیر از مددجو است (مثلاً سرپرست) — مغایرت یعنی شبا با صاحب حساب ثبت‌شده یکی نیست.",
  },
  {
    id: "madadjo",
    labelFa: "کد ملی مددجو ↔ شبا",
    shortFa: "مددجو",
    descFa:
      "سیاح تعلق شبا را با کد ملی خود مددجو بررسی می‌کند؛ برای اطمینان از اینکه حساب به نام مددجو است.",
    descAdminFa: "شناسه: Person.NID (مددجو / CID).",
    whenFa:
      "وقتی انتظار دارید حساب به نام مددجو باشد — مغایرت رایج وقتی حساب به نام دیگری است؛ در آن صورت حالت «صاحب حساب» را انتخاب کنید.",
  },
];

type Props = {
  scope: SayahMatchScope;
  trId?: number | null;
  /** Yarane: fallback related centers by supply when txn has no pay rows yet. */
  supplyLocationId?: number | null;
  /** Extra help under the title */
  hint?: ReactNode;
  isAdmin?: boolean;
  /** External disable (e.g. parent nav lock). Spinner stays local via `running`. */
  busy?: boolean;
  /** Notify parent so stepper/قبلی/ادامه stay locked while Sayah runs. */
  onBusy?: (busy: boolean) => void;
  onError?: (message: string | null) => void;
  /** Gate passed (or admin override recorded by parent). */
  gateOk: boolean;
  onGateChange: (ok: boolean) => void;
  checked: boolean;
  onCheckedChange: (v: boolean) => void;
  onPrev?: () => void;
  onNext?: () => void;
  nextDisabled?: boolean;
  nextLabel?: string;
  /** Controls rendered immediately beside «اجرای تطبیق سیاح». */
  besideSayah?: ReactNode;
  /** Keep سیاح as the highlighted primary action (default true). */
  sayahPrimary?: boolean;
  /** Fired when user starts «اجرای تطبیق سیاح». */
  onSayahClick?: () => void;
  /** When true, render only the body (parent supplies NavButtons). */
  hideNav?: boolean;
};

export function SayahMatchPanel(props: Props) {
  const hookAdmin = useIsAdmin();
  /** Prefer parent ACL flag when provided (operators must not see admin chrome). */
  const isAdmin =
    props.isAdmin !== undefined ? !!props.isAdmin : hookAdmin;
  const showNidMode = props.scope === "mostamari-pay";
  const [nidMode, setNidMode] = useState<SayahNidMode>("owner");
  const [limit, setLimit] = useState(10);
  const [msg, setMsg] = useState<string | null>(null);
  const [stats, setStats] = useState<SayahStats | null>(null);
  const [mismatches, setMismatches] = useState<SayahMismatch[]>([]);
  const [svc, setSvc] = useState<{
    configured: boolean;
    mode: string;
    restReady: boolean;
    soapReady: boolean;
  } | null>(null);
  const [running, setRunning] = useState(false);

  const selectedMode = useMemo(
    () => SAYAH_NID_MODES.find((m) => m.id === nidMode) || SAYAH_NID_MODES[0]!,
    [nidMode],
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/sayah/match");
        const data = await res.json();
        if (cancelled || !data?.ok) return;
        setSvc({
          configured: !!data.configured,
          mode: String(data.mode || "auto"),
          restReady: !!data.restReady,
          soapReady: !!data.soapReady,
        });
      } catch {
        /* ignore */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const run = useCallback(async () => {
    props.onSayahClick?.();
    setRunning(true);
    props.onBusy?.(true);
    props.onError?.(null);
    setMsg(null);
    const ac = new AbortController();
    /** Keep UI from spinning forever if SQL/Sayah stalls (busy supplies like #51). */
    const abortTimer = window.setTimeout(() => ac.abort(), 50_000);
    try {
      const res = await fetch("/api/sayah/match", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: ac.signal,
        body: JSON.stringify({
          action: "batch",
          scope: props.scope,
          trId: props.trId || undefined,
          supplyLocationId: props.supplyLocationId || undefined,
          limit,
          nidMode: showNidMode ? nidMode : undefined,
          delayMs: 40,
          concurrency: 4,
        }),
      });
      const data = await res.json();
      props.onCheckedChange(true);
      if (!res.ok || !data.ok) {
        props.onGateChange(false);
        const m = data.message || "خطا در فراخوانی سیاح";
        setMsg(m);
        props.onError?.(m);
        return;
      }
      props.onGateChange(!!data.gateOk);
      setMsg(data.message || null);
      setStats({
        checked: Number(data.checked || 0),
        matchCount: Number(data.matchCount || 0),
        mismatchCount: Number(data.mismatchCount || 0),
        errorCount: Number(data.errorCount || 0),
        totalEligible: Number(data.totalEligible || 0),
        transports: Array.isArray(data.transports) ? data.transports : [],
      });
      setMismatches(Array.isArray(data.mismatches) ? data.mismatches : []);
    } catch (err) {
      props.onCheckedChange(true);
      props.onGateChange(false);
      const aborted =
        (err instanceof DOMException && err.name === "AbortError") ||
        (err instanceof Error && /abort/i.test(err.message));
      const m = aborted
        ? "مهلت تطبیق سیاح تمام شد — دوباره تلاش کنید (نمونه مراکز محل تأمین ممکن است سنگین باشد)"
        : "خطای شبکه در تطبیق سیاح";
      props.onError?.(m);
      setMsg(m);
    } finally {
      window.clearTimeout(abortTimer);
      setRunning(false);
      props.onBusy?.(false);
    }
  }, [limit, nidMode, props, showNidMode]);

  const locked = !!props.busy || running;
  const nidColTitle =
    props.scope === "yarane-center"
      ? "شناسه مرکز"
      : showNidMode && nidMode === "madadjo"
        ? "کد ملی مددجو"
        : "کد ملی صاحب حساب";

  function sayahIdentity(row: SayahMismatch): string {
    const nationalId = String(row.nationalId || "").trim();
    if (nationalId && nationalId !== "0") return nationalId;
    const legalId = String(row.legalId || "").trim();
    return legalId && legalId !== "0" ? legalId : nationalId;
  }

  return (
    <div className="panel p-5 space-y-4">
      <h2 className="font-[family-name:var(--font-display)] text-2xl">
        تطبیق شبا (سیاح)
      </h2>
      <p className="text-sm text-[var(--ink-soft)] leading-7">
        {props.hint || (
          <>
            قبل از محاسبه، تعلق شبا به شناسه ملی در سامانه سیاح بانک مرکزی بررسی
            می‌شود تا دیسکت با عدم تطابق صادر نشود.
          </>
        )}
      </p>

      {showNidMode ? (
        <div className="space-y-2 rounded-xl border border-[var(--line)] bg-[var(--paper)] px-3 py-3">
          <p className="text-sm font-semibold">سناریوی تطبیق</p>
          <UiSelect
            value={nidMode}
            disabled={locked}
            onChange={(v) => {
              const next = v === "madadjo" ? "madadjo" : "owner";
              setNidMode(next);
              setStats(null);
              setMismatches([]);
              setMsg(null);
              props.onCheckedChange(false);
              props.onGateChange(false);
            }}
            options={SAYAH_NID_MODES.map((m) => ({
              value: m.id,
              label: m.labelFa,
            }))}
          />
          <div className="text-xs leading-6 text-[var(--ink-soft)] space-y-1.5 pt-1">
            <p>
              <span className="font-semibold text-[var(--ink)]">
                انتخاب فعلی: {selectedMode.shortFa}
              </span>
              {" — "}
              {selectedMode.descFa}
              {isAdmin ? (
                <>
                  {" "}
                  <span className="opacity-80">({selectedMode.descAdminFa})</span>
                </>
              ) : null}
            </p>
            <p>
              <span className="font-semibold text-[var(--ink)]">چه زمانی:</span>{" "}
              {selectedMode.whenFa}
            </p>
            <ul className="list-disc ps-4 space-y-1">
              {SAYAH_NID_MODES.map((m) => (
                <li key={m.id} className={m.id === nidMode ? "text-[var(--ink)]" : ""}>
                  <span className="font-medium">{m.labelFa}:</span> {m.whenFa}
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : null}

      {isAdmin && svc ? (
        <div className="text-xs text-[var(--ink-soft)] flex flex-wrap gap-2">
          <span>
            وضعیت سرویس:{" "}
            {svc.configured ? (
              <span className="text-[var(--brand)]">آماده</span>
            ) : (
              <span className="text-[var(--bad)]">پیکربندی ناقص</span>
            )}
          </span>
          <span>· حالت {svc.mode}</span>
          {svc.restReady ? <span>· REST ✓</span> : <span>· REST ✗</span>}
          {svc.soapReady ? <span>· SOAP ✓</span> : null}
        </div>
      ) : null}

      {isAdmin || stats ? (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          {isAdmin ? (
            <label className="flex items-center gap-2">
              <span className="text-[var(--ink-soft)]">تعداد نمونه</span>
              <select
                className="rounded-lg border border-[var(--line)] px-2 py-1 bg-white"
                value={limit}
                disabled={locked}
                onChange={(e) => setLimit(Number(e.target.value) || 10)}
              >
                {[10, 20, 30, 50].map((n) => (
                  <option key={n} value={n}>
                    {n.toLocaleString("fa-IR")}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {stats ? (
            <span className="text-xs text-[var(--ink-soft)]">
              واجد شرایط: {stats.totalEligible.toLocaleString("fa-IR")} · بررسی:{" "}
              {stats.checked.toLocaleString("fa-IR")} · تطبیق:{" "}
              {stats.matchCount.toLocaleString("fa-IR")} · عدم تطبیق:{" "}
              {stats.mismatchCount.toLocaleString("fa-IR")}
              {stats.errorCount
                ? ` · خطا: ${stats.errorCount.toLocaleString("fa-IR")}`
                : ""}
              {isAdmin && stats.transports?.length
                ? ` · مسیر: ${stats.transports.join("+")}`
                : ""}
            </span>
          ) : null}
        </div>
      ) : null}

      {msg ? (
        <div
          className={`rounded-xl px-4 py-3 text-sm ${
            props.gateOk
              ? "bg-[#e8f4ee] text-[#1f7a4d]"
              : "bg-[#fdecea] text-[#a33]"
          }`}
        >
          {msg}
        </div>
      ) : !props.checked ? (
        <p className="text-xs text-[var(--ink-soft)]">
          هنوز بررسی انجام نشده — «اجرای تطبیق سیاح» را بزنید.
        </p>
      ) : null}

      {mismatches.length > 0 ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-[var(--ink-soft)] leading-5">
              ستون «پاسخ سیاح» متن دقیق سرویس است (نه فقط وضعیت درگاه). «OK» درگاه
              به‌معنای تطبیق شبا نیست.
            </p>
            <button
              type="button"
              className="btn btn-ghost text-xs"
              title="دانلود اکسل مغایرت سیاح"
              onClick={() => {
                const stamp = new Date()
                  .toISOString()
                  .slice(0, 10)
                  .replace(/-/g, "");
                downloadRowsAsXlsx({
                  filename: `sayah-mismatch-${props.trId || "batch"}-${stamp}`,
                  sheetName: "مغایرت سیاح",
                  columns: [
                    "nationalId",
                    "shebaId",
                    "matched",
                    "sayahDetail",
                  ],
                  columnTitles: {
                    nationalId: nidColTitle,
                    shebaId: "شبا",
                    matched: "تطبیق؟",
                    sayahDetail: "علت / پاسخ سیاح",
                  },
                  rows: mismatches.map((r) => ({
                    nationalId: sayahIdentity(r),
                    shebaId: r.shebaId,
                    matched:
                      r.result.matched === true
                        ? "بله"
                        : r.result.matched === false
                          ? "خیر"
                          : "نامشخص",
                    sayahDetail: formatSayahRowDetail(r),
                  })),
                });
              }}
            >
              دانلود مغایرت
            </button>
          </div>
          <FaDataTable
            columns={["nationalId", "shebaId", "matched", "sayahDetail"]}
            columnTitles={{
              nationalId: nidColTitle,
              shebaId: "شبا",
              matched: "تطبیق؟",
              sayahDetail: "پاسخ سیاح",
            }}
            rows={mismatches.slice(0, limit).map((r) => ({
              nationalId: sayahIdentity(r),
              shebaId: r.shebaId,
              matched:
                r.result.matched === true
                  ? "بله"
                  : r.result.matched === false
                    ? "خیر"
                    : "نامشخص",
              sayahDetail: formatSayahRowDetail(r),
            }))}
            empty="—"
          />
        </div>
      ) : null}

      {!props.hideNav ? (
        <div className="flex flex-wrap items-center gap-2 w-full" role="group">
          {props.onPrev ? (
            <button
              type="button"
              className="btn btn-ghost"
              disabled={locked}
              onClick={props.onPrev}
            >
              قبلی
            </button>
          ) : null}
          <button
            type="button"
            className={
              props.sayahPrimary === false ? "btn btn-ghost" : "btn btn-primary"
            }
            disabled={locked || svc?.configured === false}
            onClick={() => void run()}
          >
            {running ? <LoadingSpinner size="sm" inline /> : null}
            اجرای تطبیق سیاح
          </button>
          {props.besideSayah}
          {props.onNext ? (
            <button
              type="button"
              className="btn btn-ghost"
              disabled={locked || props.nextDisabled}
              onClick={props.onNext}
            >
              {props.nextLabel || "ادامه به محاسبه"}
            </button>
          ) : null}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={
              props.sayahPrimary === false ? "btn btn-ghost" : "btn btn-primary"
            }
            disabled={locked || svc?.configured === false}
            onClick={() => void run()}
          >
            {running ? <LoadingSpinner size="sm" inline /> : null}
            اجرای تطبیق سیاح
          </button>
          {props.besideSayah}
        </div>
      )}

      {!props.gateOk && props.checked && props.isAdmin ? (
        <p className="text-xs text-[var(--ink-soft)]">
          به‌عنوان ادمین می‌توانید با وجود عدم تطبیق/خطا ادامه دهید (مسئولیت رفع
          داده با شماست).
        </p>
      ) : null}
    </div>
  );
}
