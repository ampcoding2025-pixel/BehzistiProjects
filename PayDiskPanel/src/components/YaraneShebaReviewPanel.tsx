"use client";

import { useRef, useState, type ReactNode } from "react";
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
  const pageSize = 25;

  const locked = !!props.busy || running;
  const preprocessReady = !!props.preprocessSaved;
  const mostamari = props.family === "mostamari";
  const preprocessUrl = mostamari ? "/api/sayah/mostamari-preprocess" : "/api/sayah/preprocess";
  const reviewUrl = mostamari ? "/api/sayah/mostamari-review" : "/api/sayah/review";
  const rowNoun = mostamari ? "شخص" : "مرکز";
  const sayahAbort = useRef<AbortController | null>(null);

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
      setCenterCount(Number(data.centerCount || data.personCount || 0));
      setPreRows(Array.isArray(data.rows) ? data.rows : []);
      setPrePage(1);
      setPreSeen(true);
      setPreSaved(false);
      props.onPreprocessSaved?.(false);
      props.onGateChange(false);
      props.onCheckedChange(false);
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

  async function savePreprocess() {
    setRunning(true);
    props.onBusy?.(true);
    props.onError?.(null);
    try {
      const res = await fetch(preprocessUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save",
          trId: props.trId,
          rows: preRows,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        const m = data.message || "ذخیره پیش‌پردازش ناموفق بود";
        setMsg(m);
        props.onError?.(m);
        return;
      }
      setPreSaved(true);
      props.onPreprocessSaved?.(true);
      setMsg(data.message || "ذخیره شد");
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
      setMsg(
        stayed
          ? `${stayed.toLocaleString("fa-IR")} مغایرت باقی ماند`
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

  async function saveSayah() {
    setRunning(true);
    props.onBusy?.(true);
    props.onError?.(null);
    try {
      const res = await fetch(reviewUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save",
          trId: props.trId,
          rows: sayahRows,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        const m = data.message || "ذخیره مغایرت سیاح ناموفق بود";
        setMsg(m);
        props.onError?.(m);
        return;
      }
      setSayahSaved(true);
      setMsg(data.message || "ذخیره شد");
    } catch {
      const m = "خطای شبکه در ذخیره مغایرت سیاح";
      setMsg(m);
      props.onError?.(m);
    } finally {
      setRunning(false);
      props.onBusy?.(false);
    }
  }

  const resolved = sayahRows.filter((row) => row.resolvedByPreprocess).length;
  const shebaFixed = sayahRows.filter(
    (row) => !row.stayedMismatch && row.label === "شبا",
  ).length;
  const stayed = sayahRows.filter((row) => row.stayedMismatch).length;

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
        هر ردیف یک بار با مقدار خام و یک بار با مقدار پیش‌پردازش‌شده پرسیده
        می‌شود. اگر سناریویی مغایرت را رفع کند، راه‌حل در ستون راه‌حل می‌آید. اگر
        راه‌حل پیدا نشود، همان خطای دقیق سیاح نوشته می‌شود. یافته‌ها ذخیره می‌شوند
        تا دانلود دیسکت پیش‌نویس و جدول اصلی همان مقدار اصلاح‌شده را بنویسد.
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
          disabled={locked || !sayahSaved || (!props.gateOk && !props.isAdmin) || !!props.nextDisabled}
          onClick={props.onNext}
        >
          ادامه
        </button>
        {props.beside}
      </div>
      {progress ? <p className="text-sm">{progress}</p> : null}
      {msg ? <p className="text-sm leading-7">{msg}</p> : null}
      {sayahDone ? (
        <p className="text-sm leading-7 rounded-xl border border-[var(--line)] bg-[var(--paper)] px-3 py-2">
          از {centerCount.toLocaleString("fa-IR")} {mostamari ? "شخص" : "مرکز"}، پس از پیش‌پردازش{" "}
          {resolved.toLocaleString("fa-IR")} مورد رفع شد و{" "}
          {shebaFixed.toLocaleString("fa-IR")} مورد با سناریوی شبای دیگر تطبیق
          داشت. {stayed.toLocaleString("fa-IR")} مورد همچنان مغایرت دارد.
        </p>
      ) : null}
      <div className="sheba-review">
        <FaDataTable
          columns={[
            "title",
            "label",
            "correctedNid",
            "rawSheba",
            "downloadSheba",
            "correctedMatched",
            "reason",
            "solution",
          ]}
          columnTitles={{
            title: mostamari ? "شخص" : "مرکز",
            label: "برچسب",
            correctedNid: "شناسه",
            rawSheba: "شبا خام",
            downloadSheba: "شبا دانلود",
            correctedMatched: "سیاح",
            reason: "علت",
            solution: "راه‌حل",
          }}
          rows={sayahRows
            .slice((sayahPage - 1) * pageSize, sayahPage * pageSize)
            .map((row) => ({
              title: `${row.centerId} · ${row.title}`,
              label: row.label,
              correctedNid: row.correctedNid || "—",
              rawSheba: row.rawSheba || "—",
              downloadSheba: row.downloadSheba || "—",
              correctedMatched: matchFa(row.correctedMatched),
              reason: row.reason,
              solution: row.solution || row.sayahMessage || "—",
            }))}
          empty={sayahDone ? "مغایرتی نماند" : "—"}
          page={sayahPage}
          totalPages={Math.max(1, Math.ceil(sayahRows.length / pageSize))}
          total={sayahRows.length}
          pageSize={pageSize}
          onPageChange={setSayahPage}
        />
      </div>
    </div>
  );
}
