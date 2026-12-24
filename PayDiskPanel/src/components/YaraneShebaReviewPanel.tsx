"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { FaDataTable } from "@/components/FaDataTable";
import { LoadingSpinner } from "@/components/LoadingSpinner";

type PreprocessRow = {
  centerId: string;
  title: string;
  rawNid: string;
  rawSheba: string;
  correctedNid: string;
  correctedSheba: string;
  reason: string;
  solution: string;
  missingNid: boolean;
  missingSheba: boolean;
};

type SayahRow = {
  centerId: string;
  title: string;
  rawNid: string;
  rawSheba: string;
  correctedNid: string;
  correctedSheba: string;
  downloadSheba: string;
  rawMatched: boolean | null;
  correctedMatched: boolean | null;
  resolvedByPreprocess: boolean;
  stayedMismatch: boolean;
  missingOrBroken: boolean;
  fromPreprocess?: boolean;
  label: string;
  reason: string;
  solution: string;
  sayahMessage: string;
};

type Props = {
  mode: "preprocess" | "sayah";
  family?: "yarane" | "mostamari";
  trId: number;
  busy?: boolean;
  isAdmin?: boolean;
  gateOk: boolean;
  preprocessSaved?: boolean;
  onBusy?: (busy: boolean) => void;
  onError?: (message: string | null) => void;
  onGateChange: (ok: boolean) => void;
  onCheckedChange: (checked: boolean) => void;
  onPreprocessSaved?: (saved: boolean) => void;
  onPrev?: () => void;
  onNext?: () => void;
  nextDisabled?: boolean;
  beside?: ReactNode;
  hint?: ReactNode;
};

function matchFa(value: boolean | null): string {
  if (value === true) return "بله";
  if (value === false) return "خیر";
  return "ارسال نشد";
}

export function YaraneShebaReviewPanel(props: Props) {
  const [running, setRunning] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [centerCount, setCenterCount] = useState(0);
  const [preRows, setPreRows] = useState<PreprocessRow[]>([]);
  const [preSeen, setPreSeen] = useState(false);
  const [preSaved, setPreSaved] = useState(false);
  const [sayahRows, setSayahRows] = useState<SayahRow[]>([]);
  const [sayahDone, setSayahDone] = useState(false);
  const [sayahSaved, setSayahSaved] = useState(false);
  const [progress, setProgress] = useState("");
  const [prePage, setPrePage] = useState(1);
  const [sayahPage, setSayahPage] = useState(1);
  const [resolvedPage, setResolvedPage] = useState(1);
  const pageSize = 10;

  const locked = !!props.busy || running;
  const preprocessReady = !!props.preprocessSaved;
  const mostamari = props.family === "mostamari";
  const preprocessUrl = mostamari ? "/api/sayah/mostamari-preprocess" : "/api/sayah/preprocess";
  const reviewUrl = mostamari ? "/api/sayah/mostamari-review" : "/api/sayah/review";
  const rowNoun = mostamari ? "شخص" : "مرکز";
  const sayahAbort = useRef<AbortController | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function restoreSaved() {
      try {
        if (props.mode === "preprocess") {
          const res = await fetch(preprocessUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "load", trId: props.trId }),
          });
          const data = await res.json().catch(() => null);
          if (cancelled || !res.ok || !data?.ok || !data.saved) return;
          const rows = Array.isArray(data.rows) ? (data.rows as PreprocessRow[]) : [];
          setPreRows(rows);
          setPreSeen(true);
          setPreSaved(true);
          setPrePage(1);
          props.onPreprocessSaved?.(true);
          setMsg(
            rows.length
              ? `${rows.length.toLocaleString("fa-IR")} ردیف پیش‌پردازش ذخیره‌شده بارگذاری شد`
              : "پیش‌پردازش این تراکنش قبلاً ذخیره شده است",
          );
          return;
        }
        const res = await fetch(reviewUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "load", trId: props.trId }),
        });
        const data = await res.json().catch(() => null);
        if (cancelled || !res.ok || !data?.ok) return;
        if (data.preprocessSaved) props.onPreprocessSaved?.(true);
        if (!data.saved) return;
        const rows = Array.isArray(data.rows) ? (data.rows as SayahRow[]) : [];
        const stayed = Number(data.stayedCount || 0);
        setSayahRows(rows);
        setSayahPage(1);
        setResolvedPage(1);
        setSayahDone(true);
        setSayahSaved(true);
        props.onCheckedChange(true);
        props.onGateChange(!!data.gateOk);
        setMsg(
          stayed
            ? `نتیجه ذخیره‌شده سیاح بارگذاری شد. ${stayed.toLocaleString("fa-IR")} مغایرت مانده است و ادامه ممکن است`
            : "نتیجه ذخیره‌شده سیاح بارگذاری شد و مغایرت بازی نمانده است",
        );
      } catch {
        /* saved review is optional on first open */
      }
    }
    void restoreSaved();
    return () => {
      cancelled = true;
    };
    // Restore once per transaction and step. Callbacks are stable setters from the wizard.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.trId, props.mode, props.family]);

  async function scanPreprocess() {
    setRunning(true);
    props.onBusy?.(true);
    props.onError?.(null);
    setMsg(null);
    try {
      const res = await fetch(preprocessUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "scan", trId: props.trId }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        const m = data.message || "بررسی ورود داده ناموفق بود";
        setMsg(m);
        props.onError?.(m);
        return;
      }
      const checked = Number(data.centerCount || data.personCount || 0);
      setCenterCount(checked);
      const rows = Array.isArray(data.rows) ? data.rows : [];
      setPreRows(rows);
      setPrePage(1);
      setPreSeen(true);
      setPreSaved(false);
      props.onPreprocessSaved?.(false);
      props.onGateChange(false);
      props.onCheckedChange(false);
      if (!rows.length && checked > 0) {
        const saved = await persistPreprocess(rows);
        if (saved) {
          setMsg("ایراد ورود داده پیدا نشد و ادامه فعال است");
          return;
        }
        return;
      }
      setMsg(data.message || null);
    } catch {
      const m = "خطای شبکه در بررسی ورود داده";
      setMsg(m);
      props.onError?.(m);
    } finally {
      setRunning(false);
      props.onBusy?.(false);
    }
  }

  async function persistPreprocess(rows: PreprocessRow[]) {
    const res = await fetch(preprocessUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "save",
        trId: props.trId,
        rows,
      }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) {
      const m = data?.message || "ذخیره پیش‌پردازش ناموفق بود";
      setMsg(m);
      props.onError?.(m);
      return false;
    }
    setPreSaved(true);
    props.onPreprocessSaved?.(true);
    return true;
  }

  async function savePreprocess() {
    setRunning(true);
    props.onBusy?.(true);
    props.onError?.(null);
    try {
      const saved = await persistPreprocess(preRows);
      if (saved) setMsg("ذخیره شد");
    } catch {
      const m = "خطای شبکه در ذخیره پیش‌پردازش";
      setMsg(m);
      props.onError?.(m);
    } finally {
      setRunning(false);
      props.onBusy?.(false);
    }
  }

  function stopSayah() {
    sayahAbort.current?.abort();
  }

  async function runSayah() {
    sayahAbort.current?.abort();
    const ac = new AbortController();
    sayahAbort.current = ac;
    setRunning(true);
    props.onBusy?.(true);
    props.onError?.(null);
    setSayahRows([]);
    setSayahPage(1);
    setResolvedPage(1);
    setSayahDone(false);
    setSayahSaved(false);
    props.onGateChange(false);
    const collected: SayahRow[] = [];
    let offset = 0;
    let total = centerCount;
    try {
      for (;;) {
        if (ac.signal.aborted) throw new DOMException("stopped", "AbortError");
        setProgress(
          `بررسی همه ${rowNoun}‌ها: ${offset.toLocaleString("fa-IR")} از ${total.toLocaleString("fa-IR")}`,
        );
        let data: {
          ok?: boolean;
          message?: string;
          centerCount?: number;
          personCount?: number;
          rows?: SayahRow[];
          nextOffset?: number;
          done?: boolean;
        } | null = null;
        let lastError = "";
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            const res = await fetch(reviewUrl, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              signal: ac.signal,
              body: JSON.stringify({
                action: "batch",
                trId: props.trId,
                offset,
                limit: 20,
              }),
            });
            data = await res.json().catch(() => null);
            if (res.ok && data?.ok) break;
            lastError = data?.message || `تطبیق سیاح ناموفق بود (${res.status})`;
            data = null;
          } catch (err) {
            if (ac.signal.aborted) throw err;
            lastError = err instanceof Error ? err.message : "خطای شبکه در تطبیق سیاح";
            data = null;
          }
        }
        if (!data?.ok) {
          const m = lastError || "خطای شبکه در تطبیق سیاح";
          setMsg(m);
          props.onError?.(m);
          return;
        }
        total = Number(data.centerCount || data.personCount || total);
        setCenterCount(total);
        if (Array.isArray(data.rows)) collected.push(...data.rows);
        setSayahRows([...collected]);
        offset = Number(data.nextOffset || offset);
        if (data.done) break;
      }
      setSayahDone(true);
      props.onCheckedChange(true);
      const stayed = collected.filter((row) => row.stayedMismatch).length;
      props.onGateChange(stayed === 0);
      if (!stayed && total > 0) {
        const saved = await persistSayah(collected);
        if (saved) {
          setMsg(
            mostamari
              ? "پس از آزمون همه اشخاص، مغایرت بازی برای سیاح نماند و ادامه فعال است"
              : "پس از آزمون شباهای مرکز، مغایرت بازی برای سیاح نماند و ادامه فعال است",
          );
          return;
        }
        return;
      }
      setMsg(
        stayed
          ? `${stayed.toLocaleString("fa-IR")} مغایرت باقی ماند. پس از ذخیره می‌توان ادامه داد`
          : mostamari
            ? "پس از آزمون همه اشخاص، مغایرت بازی برای سیاح نماند"
            : "پس از آزمون شباهای مرکز، مغایرت بازی برای سیاح نماند",
      );
    } catch (err) {
      const stopped = ac.signal.aborted || (err instanceof DOMException && err.name === "AbortError");
      const m = stopped
        ? "تطبیق سیاح متوقف شد"
        : err instanceof Error && err.message
          ? err.message
          : "خطای شبکه در تطبیق سیاح";
      setMsg(m);
      props.onError?.(stopped ? null : m);
    } finally {
      if (sayahAbort.current === ac) sayahAbort.current = null;
      setProgress("");
      setRunning(false);
      props.onBusy?.(false);
    }
  }

  async function persistSayah(rows: SayahRow[]) {
    const res = await fetch(reviewUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "save",
        trId: props.trId,
        rows,
      }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) {
      const m = data?.message || "ذخیره مغایرت سیاح ناموفق بود";
      setMsg(m);
      props.onError?.(m);
      return false;
    }
    setSayahSaved(true);
    props.onCheckedChange(true);
    return true;
  }

  async function saveSayah() {
    setRunning(true);
    props.onBusy?.(true);
    props.onError?.(null);
    try {
      const saved = await persistSayah(sayahRows);
      if (saved) setMsg("ذخیره شد");
    } catch {
      const m = "خطای شبکه در ذخیره مغایرت سیاح";
      setMsg(m);
      props.onError?.(m);
    } finally {
      setRunning(false);
      props.onBusy?.(false);
    }
  }

  const resolvedRows = sayahRows.filter((row) => !row.stayedMismatch);
  const stayedRows = sayahRows.filter((row) => row.stayedMismatch);
  const resolved = sayahRows.filter((row) => row.resolvedByPreprocess).length;
  const shebaFixed = sayahRows.filter(
    (row) => !row.stayedMismatch && row.label === "شبا",
  ).length;
  const ownerFixed = sayahRows.filter(
    (row) => !row.stayedMismatch && row.label === "نوع مالک",
  ).length;
  const stayed = stayedRows.length;
  const fromPreprocess = (row: SayahRow) =>
    !!row.fromPreprocess || !!row.missingOrBroken || !!row.resolvedByPreprocess;
  const sayahTableRows = (rows: SayahRow[], page: number) =>
    rows.slice((page - 1) * pageSize, page * pageSize).map((row) => ({
      title: `${row.centerId} · ${row.title}`,
      source: fromPreprocess(row) ? "پیش‌پردازش" : "سیاح",
      label: row.label,
      rawNid: row.rawNid || "—",
      correctedNid: row.correctedNid || "—",
      rawMatched: matchFa(row.rawMatched),
      correctedMatched: matchFa(row.correctedMatched),
      reason: row.reason,
      solution: row.solution || row.sayahMessage || "—",
    }));
  const sayahColumns = [
    "title",
    "source",
    "label",
    "rawNid",
    "correctedNid",
    "rawMatched",
    "correctedMatched",
    "reason",
    "solution",
  ];
  const sayahColumnTitles = {
    title: mostamari ? "شخص" : "مرکز",
    source: "منبع",
    label: "برچسب",
    rawNid: "شناسه خام",
    correctedNid: "شناسه اصلاح‌شده",
    rawMatched: "سیاح بدون اصلاح",
    correctedMatched: "سیاح با اصلاح",
    reason: "علت",
    solution: "راه‌حل",
  };

  if (props.mode === "preprocess") {
    return (
      <div className="panel p-5 space-y-4">
        <h2 className="font-[family-name:var(--font-display)] text-2xl">
          پیش‌پردازش شبا و شناسه
        </h2>
        {props.hint ? (
          <p className="text-sm text-[var(--ink-soft)] leading-7">{props.hint}</p>
        ) : null}
        <p className="text-sm text-[var(--ink-soft)] leading-7">
          همه {mostamari ? "اشخاص حقیقی" : "مراکز"} همین تراکنش از نظر فاصله، حروف
          کوچک IR، حرف l به‌جای I، صفر جاافتاده، طول نادرست، و شبای خراب بررسی
          می‌شوند. اگر سناریویی مقدار را درست کند، راه‌حل در ستون راه‌حل می‌آید.
        </p>
        <div className="flex flex-wrap gap-2 items-center">
          {props.onPrev ? (
            <button type="button" className="btn btn-ghost" disabled={locked} onClick={props.onPrev}>
              قبلی
            </button>
          ) : null}
          <button type="button" className="btn btn-primary" disabled={locked} onClick={() => void scanPreprocess()}>
            {running ? <LoadingSpinner size="sm" inline /> : null}
            بررسی ورود داده
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            disabled={locked || !preSeen}
            onClick={() => void savePreprocess()}
          >
            ذخیره ورود اطلاعات غلط
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            disabled={locked || !preSeen || !preSaved}
            onClick={props.onNext}
          >
            ادامه
          </button>
          {props.beside}
        </div>
        <Link
          href={`/reports/sheba-preprocess?trId=${props.trId}&family=${mostamari ? "mostamari" : "yarane"}`}
          className="btn btn-ghost text-xs"
        >
          پیگیری در گزارش پیش‌پردازش
        </Link>
        {msg ? <p className="text-sm leading-7">{msg}</p> : null}
        {preSeen ? (
          <p className="text-sm text-[var(--ink-soft)]">
            {mostamari ? "اشخاص" : "مراکز"}: {centerCount.toLocaleString("fa-IR")} · ایراد ورود داده:{" "}
            {preRows.length.toLocaleString("fa-IR")}
          </p>
        ) : null}
        <div className="sheba-review">
          <FaDataTable
            columns={[
              "title",
              "rawNid",
              "correctedNid",
              "rawSheba",
              "correctedSheba",
              "reason",
              "solution",
            ]}
            columnTitles={{
              title: mostamari ? "شخص" : "مرکز",
              rawNid: "شناسه خام",
              correctedNid: "شناسه اصلاح‌شده",
              rawSheba: "شبا خام",
              correctedSheba: "شبا اصلاح‌شده",
              reason: "علت",
              solution: "راه‌حل",
            }}
            rows={preRows
              .slice((prePage - 1) * pageSize, prePage * pageSize)
              .map((row) => ({
                title: `${row.centerId} · ${row.title}`,
                rawNid: row.rawNid || "—",
                correctedNid: row.correctedNid || "—",
                rawSheba: row.rawSheba || "—",
                correctedSheba: row.correctedSheba || "—",
                reason: row.reason,
                solution: row.solution || "—",
              }))}
            empty={preSeen ? "ایراد ورود داده نیست" : "—"}
            page={prePage}
            totalPages={Math.max(1, Math.ceil(preRows.length / pageSize))}
            total={preRows.length}
            pageSize={pageSize}
            onPageChange={setPrePage}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="panel p-5 space-y-4">
      <h2 className="font-[family-name:var(--font-display)] text-2xl">
        تطبیق شبا (سیاح)
      </h2>
      {props.hint ? (
        <p className="text-sm text-[var(--ink-soft)] leading-7">{props.hint}</p>
      ) : null}
      <p className="text-sm text-[var(--ink-soft)] leading-7">
        همه {mostamari ? "اشخاص حقیقی" : "مراکز"} تراکنش بررسی می‌شوند، نه نمونه.
        ردیف‌هایی که در پیش‌پردازش شبا و شناسه آمده‌اند یک بار بدون اصلاح و یک
        بار با مقدار اصلاح‌شده در سیاح پرسیده می‌شوند. اگر اصلاح، تطبیق را درست
        کند، ردیف در جدول رفع‌شده می‌آید. جدول دوم مغایرت‌های مانده است؛ این‌ها
        ممکن است از پیش‌پردازش مانده باشند یا فقط سیاح آن‌ها را پیدا کرده باشد.
      </p>
      {!preprocessReady ? (
        <p className="text-sm leading-7">ابتدا مرحله پیش‌پردازش شبا و شناسه را ذخیره کنید.</p>
      ) : null}
      <div className="flex flex-wrap gap-2 items-center">
        {props.onPrev ? (
          <button type="button" className="btn btn-ghost" disabled={locked} onClick={props.onPrev}>
            قبلی
          </button>
        ) : null}
        <button
          type="button"
          className="btn btn-primary"
          disabled={locked || !preprocessReady}
          onClick={() => void runSayah()}
        >
          {running ? <LoadingSpinner size="sm" inline /> : null}
          اجرای تطبیق سیاح
        </button>
        {running ? (
          <button type="button" className="btn btn-ghost" onClick={stopSayah}>
            توقف
          </button>
        ) : null}
        <button
          type="button"
          className="btn btn-ghost"
          disabled={locked || !sayahDone}
          onClick={() => void saveSayah()}
        >
          ذخیره عدم انطباق سیاح
        </button>
        <button
          type="button"
          className="btn btn-ghost"
          disabled={locked || !sayahSaved || !!props.nextDisabled}
          onClick={props.onNext}
        >
          ادامه
        </button>
        {props.beside}
      </div>
      <Link
        href={`/reports/sayah-mismatch?trId=${props.trId}&family=${mostamari ? "mostamari" : "yarane"}`}
        className="btn btn-ghost text-xs"
      >
        پیگیری در گزارش مغایرت سیاح
      </Link>
      {progress ? <p className="text-sm">{progress}</p> : null}
      {msg ? <p className="text-sm leading-7">{msg}</p> : null}
      {sayahDone ? (
        <p className="text-sm leading-7 rounded-xl border border-[var(--line)] bg-[var(--paper)] px-3 py-2">
          {centerCount > 0 ? (
            <>
              از {centerCount.toLocaleString("fa-IR")} {mostamari ? "شخص" : "مرکز"}، پس از پیش‌پردازش{" "}
              {resolved.toLocaleString("fa-IR")} مورد رفع شد و{" "}
              {shebaFixed.toLocaleString("fa-IR")} مورد با سناریوی شبای دیگر تطبیق
              داشت و {ownerFixed.toLocaleString("fa-IR")} مورد با نوع مالک دیگر
              تطبیق داشت. {stayed.toLocaleString("fa-IR")} مورد همچنان مغایرت دارد.
            </>
          ) : (
            <>
              {sayahRows.length.toLocaleString("fa-IR")} یافته ذخیره‌شده سیاح.
              {stayed
                ? ` ${stayed.toLocaleString("fa-IR")} مورد همچنان مغایرت دارد.`
                : " مغایرت بازی نمانده است."}
            </>
          )}
        </p>
      ) : null}
      {sayahDone || sayahRows.length ? (
        <>
          <div className="sheba-review space-y-2">
            <h3 className="text-lg font-[family-name:var(--font-display)]">
              رفع‌شده
            </h3>
            <p className="text-sm text-[var(--ink-soft)] leading-7">
              ردیف‌هایی که سیاح تطبیق داد. اگر با نوع مالک دیگر تطبیق خورده باشد،
              علت همان توضیح رفع است؛ مثلاً با نوع مالک حقیقی تطبیق دارد، ولی مرکز
              حقوقی ثبت شده.
            </p>
            <FaDataTable
              columns={sayahColumns}
              columnTitles={sayahColumnTitles}
              rows={sayahTableRows(resolvedRows, resolvedPage)}
              empty={sayahDone ? "ردیفی رفع نشد" : "—"}
              page={resolvedPage}
              totalPages={Math.max(1, Math.ceil(resolvedRows.length / pageSize))}
              total={resolvedRows.length}
              pageSize={pageSize}
              onPageChange={setResolvedPage}
            />
          </div>
          <div className="sheba-review space-y-2">
            <h3 className="text-lg font-[family-name:var(--font-display)]">
              همچنان رفع‌نشده
            </h3>
            <p className="text-sm text-[var(--ink-soft)] leading-7">
              مغایرت مانده ممکن است در پیش‌پردازش شبا و شناسه دیده شده باشد یا فقط
              سیاح آن را پیدا کرده باشد. برای ردیف پیش‌پردازش، نتیجه بدون اصلاح و با
              اصلاح جدا آمده است.
            </p>
            <FaDataTable
              columns={sayahColumns}
              columnTitles={sayahColumnTitles}
              rows={sayahTableRows(stayedRows, sayahPage)}
              empty={sayahDone ? "مغایرتی نماند" : "—"}
              page={sayahPage}
              totalPages={Math.max(1, Math.ceil(stayedRows.length / pageSize))}
              total={stayedRows.length}
              pageSize={pageSize}
              onPageChange={setSayahPage}
            />
          </div>
        </>
      ) : (
        <div className="sheba-review">
          <FaDataTable
            columns={sayahColumns}
            columnTitles={sayahColumnTitles}
            rows={[]}
            empty="—"
            page={1}
            totalPages={1}
            total={0}
            pageSize={pageSize}
            onPageChange={() => undefined}
          />
        </div>
      )}
    </div>
  );
}
