"use client";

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

function needsSayahRetry(row: SayahRow): boolean {
  return (
    row.stayedMismatch &&
    !row.missingOrBroken &&
    row.correctedMatched == null &&
    row.rawMatched == null
  );
}

export function YaraneShebaReviewPanel(props: Props) {
  const [running, setRunning] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [centerCount, setCenterCount] = useState(0);
  const [preRows, setPreRows] = useState<PreprocessRow[]>([]);
  const [preSeen, setPreSeen] = useState(false);
  const [preSaved, setPreSaved] = useState(false);
  const [sayahRows, setSayahRows] = useState<SayahRow[]>([]);
  const [resolvedPageRows, setResolvedPageRows] = useState<SayahRow[]>([]);
  const [stayedPageRows, setStayedPageRows] = useState<SayahRow[]>([]);
  const [resolvedTotal, setResolvedTotal] = useState(0);
  const [stayedTotal, setStayedTotal] = useState(0);
  const [failedTotal, setFailedTotal] = useState(0);
  const [canResume, setCanResume] = useState(false);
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
        if (mostamari) {
          const job = data.job as { status?: string; checkedCount?: number; totalCount?: number } | undefined;
          const incomplete =
            !!job &&
            (job.status === "running" || job.status === "stopped" || job.status === "error") &&
            Number(job.checkedCount || 0) < Number(job.totalCount || 0);
          setCanResume(incomplete);
          setFailedTotal(Number(data.failedCount || 0));
          if (job?.status === "running") {
            const ac = new AbortController();
            sayahAbort.current = ac;
            setRunning(true);
            props.onBusy?.(true);
            setCenterCount(Number(job.totalCount || 0));
            try {
              await watchMostamariScan(ac);
            } catch (err) {
              if (!cancelled) {
                const m = err instanceof Error ? err.message : "تطبیق سیاح ناموفق بود";
                setMsg(m);
              }
            } finally {
              if (!cancelled) {
                setRunning(false);
                props.onBusy?.(false);
                setProgress("");
              }
            }
            return;
          }
          if (!data.saved && job?.status !== "done") return;
          setResolvedPageRows(Array.isArray(data.resolvedRows) ? data.resolvedRows : []);
          setStayedPageRows(Array.isArray(data.stayedRows) ? data.stayedRows : []);
          setResolvedTotal(Number(data.resolvedCount || 0));
          setStayedTotal(Number(data.stayedCount || 0));
          setCenterCount(Number(job?.totalCount || 0));
          setSayahPage(1);
          setResolvedPage(1);
          setSayahDone(true);
          setSayahSaved(!!data.saved);
          props.onCheckedChange(true);
          props.onGateChange(!!data.gateOk || (!!data.saved && Number(data.stayedCount || 0) === 0));
          const stayed = Number(data.stayedCount || 0);
          setMsg(
            stayed
              ? `نتیجه ذخیره‌شده سیاح بارگذاری شد. ${stayed.toLocaleString("fa-IR")} مغایرت مانده است و ادامه ممکن است`
              : "نتیجه سیاح بارگذاری شد و مغایرت بازی نمانده است",
          );
          return;
        }
        if (!data.saved) return;
        const rows = Array.isArray(data.rows) ? (data.rows as SayahRow[]) : [];
        const stayed = Number(data.stayedCount || 0);
        setSayahRows(rows);
        setFailedTotal(rows.filter(needsSayahRetry).length);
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
      if (mostamari) {
        const countRes = await fetch(preprocessUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "count", trId: props.trId }),
        });
        const countData = await countRes.json().catch(() => null);
        if (!countRes.ok || !countData?.ok) {
          throw new Error(countData?.message || "شمارش اشخاص ناموفق بود");
        }
        const total = Number(countData.personCount || 0);
        setCenterCount(total);
        const rows: PreprocessRow[] = [];
        let afterPersonId = 0;
        let afterSupplyId = 0;
        let checked = 0;
        for (;;) {
          setProgress(
            `بررسی ورود داده صفحه‌به‌صفحه: ${checked.toLocaleString("fa-IR")} از ${total.toLocaleString("fa-IR")}`,
          );
          const res = await fetch(preprocessUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "scan",
              trId: props.trId,
              afterPersonId,
              afterSupplyId,
              limit: 400,
            }),
          });
          const data = await res.json().catch(() => null);
          if (!res.ok || !data?.ok) {
            throw new Error(data?.message || "بررسی ورود داده ناموفق بود");
          }
          rows.push(...(Array.isArray(data.rows) ? data.rows : []));
          checked += Number(data.checked || 0);
          afterPersonId = Number(data.nextPersonId || afterPersonId);
          afterSupplyId = Number(data.nextSupplyId || afterSupplyId);
          if (data.done) break;
        }
        setPreRows(rows);
        setPrePage(1);
        setPreSeen(true);
        setPreSaved(false);
        props.onPreprocessSaved?.(false);
        props.onGateChange(false);
        props.onCheckedChange(false);
        if (!rows.length && total > 0) {
          const saved = await persistPreprocess(rows);
          if (saved) setMsg("ایراد ورود داده پیدا نشد و ادامه فعال است");
          return;
        }
        setMsg(
          rows.length
            ? `${rows.length.toLocaleString("fa-IR")} شخص با ایراد ورود داده`
            : "ایراد ورود داده پیدا نشد",
        );
        return;
      }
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
    } catch (err) {
      const m =
        err instanceof Error && err.message
          ? err.message
          : "خطای شبکه در بررسی ورود داده";
      setMsg(m);
      props.onError?.(m);
    } finally {
      setProgress("");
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
    if (mostamari) {
      void fetch(reviewUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "stop", trId: props.trId }),
      });
    }
  }

  async function loadMostamariFindingPages(resolvedAt = 1, stayedAt = 1) {
    const [resolvedRes, stayedRes] = await Promise.all([
      fetch(reviewUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "page",
          trId: props.trId,
          stayed: false,
          page: resolvedAt,
          pageSize,
        }),
      }),
      fetch(reviewUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "page",
          trId: props.trId,
          stayed: true,
          page: stayedAt,
          pageSize,
        }),
      }),
    ]);
    const resolvedData = await resolvedRes.json().catch(() => null);
    const stayedData = await stayedRes.json().catch(() => null);
    if (resolvedData?.ok) {
      setResolvedPageRows(Array.isArray(resolvedData.rows) ? resolvedData.rows : []);
      setResolvedTotal(Number(resolvedData.total || 0));
    }
    if (stayedData?.ok) {
      setStayedPageRows(Array.isArray(stayedData.rows) ? stayedData.rows : []);
      setStayedTotal(Number(stayedData.total || 0));
    }
  }

  async function watchMostamariScan(ac: AbortController) {
    for (;;) {
      if (ac.signal.aborted) throw new DOMException("stopped", "AbortError");
      const res = await fetch(reviewUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: ac.signal,
        body: JSON.stringify({ action: "status", trId: props.trId }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        throw new Error(data?.message || "خواندن پیشرفت سیاح ناموفق بود");
      }
      const job = data.job as {
        status?: string;
        checkedCount?: number;
        totalCount?: number;
        stayedCount?: number;
        failedCount?: number;
        message?: string;
      };
      const checked = Number(job?.checkedCount || 0);
      const total = Number(job?.totalCount || 0);
      setCenterCount(total);
      setFailedTotal(Number(data.failedCount || job?.failedCount || 0));
      setProgress(
        `بررسی صفحه‌به‌صفحه همه اشخاص: ${checked.toLocaleString("fa-IR")} از ${total.toLocaleString("fa-IR")}`,
      );
      if (job?.status === "done") {
        await loadMostamariFindingPages(1, 1);
        setSayahDone(true);
        setCanResume(false);
        props.onCheckedChange(true);
        const stayed = Number(data.stayedCount || job.stayedCount || 0);
        setStayedTotal(stayed);
        props.onGateChange(stayed === 0);
        if (stayed === 0) {
          setSayahSaved(true);
          setMsg("پس از آزمون همه اشخاص، مغایرت بازی برای سیاح نماند و ادامه فعال است");
        } else {
          setSayahSaved(false);
          setMsg(`${stayed.toLocaleString("fa-IR")} مغایرت باقی ماند. پس از ذخیره می‌توان ادامه داد`);
        }
        return;
      }
      if (job?.status === "stopped") {
        setCanResume(true);
        setSayahDone(false);
        setMsg("تطبیق سیاح متوقف شد و از همین نقطه قابل ادامه است");
        return;
      }
      if (job?.status === "error") {
        setCanResume(true);
        throw new Error(job.message || "تطبیق سیاح ناموفق بود");
      }
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
  }

  async function runSayah(resume = false) {
    sayahAbort.current?.abort();
    const ac = new AbortController();
    sayahAbort.current = ac;
    setRunning(true);
    props.onBusy?.(true);
    props.onError?.(null);
    setMsg(null);
    setSayahRows([]);
    setResolvedPageRows([]);
    setStayedPageRows([]);
    setSayahPage(1);
    setResolvedPage(1);
    setSayahDone(false);
    setSayahSaved(false);
    props.onGateChange(false);
    const batchSize = 20;
    const workers = 2;
    try {
      if (mostamari) {
        const startRes = await fetch(reviewUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: ac.signal,
          body: JSON.stringify({ action: "start", trId: props.trId, resume }),
        });
        const startData = await startRes.json().catch(() => null);
        if (!startRes.ok || !startData?.ok) {
          throw new Error(startData?.message || "شروع تطبیق سیاح ناموفق بود");
        }
        setCenterCount(Number(startData.job?.totalCount || 0));
        await watchMostamariScan(ac);
        return;
      }
      const countRes = await fetch(reviewUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: ac.signal,
        body: JSON.stringify({ action: "count", trId: props.trId }),
      });
      const countData = await countRes.json().catch(() => null);
      if (!countRes.ok || !countData?.ok) {
        throw new Error(countData?.message || "شمارش ردیف‌های تطبیق سیاح ناموفق بود");
      }
      const total = Number(countData.centerCount || countData.personCount || 0);
      setCenterCount(total);
      const offsets: number[] = [];
      for (let offset = 0; offset < total; offset += batchSize) offsets.push(offset);
      const byOffset = new Map<number, SayahRow[]>();
      let finished = 0;
      const showProgress = () => {
        setProgress(
          `بررسی هم‌زمان همه ${rowNoun}‌ها: ${finished.toLocaleString("fa-IR")} از ${total.toLocaleString("fa-IR")}`,
        );
      };
      showProgress();

      const fetchBatch = async (offset: number) => {
        let lastError = "";
        for (let attempt = 0; attempt < 3; attempt++) {
          if (ac.signal.aborted) throw new DOMException("stopped", "AbortError");
          try {
            const res = await fetch(reviewUrl, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              signal: ac.signal,
              body: JSON.stringify({
                action: "batch",
                trId: props.trId,
                offset,
                limit: batchSize,
              }),
            });
            const data = (await res.json().catch(() => null)) as {
              ok?: boolean;
              message?: string;
              rows?: SayahRow[];
            } | null;
            if (res.ok && data?.ok) return Array.isArray(data.rows) ? data.rows : [];
            lastError = data?.message || `تطبیق سیاح ناموفق بود (${res.status})`;
          } catch (err) {
            if (ac.signal.aborted) throw err;
            lastError = err instanceof Error ? err.message : "خطای شبکه در تطبیق سیاح";
          }
        }
        throw new Error(lastError || "خطای شبکه در تطبیق سیاح");
      };

      const runOffsets = async (queue: number[]) => {
        const pending = [...queue];
        const failed: number[] = [];
        const worker = async () => {
          for (;;) {
            if (ac.signal.aborted) throw new DOMException("stopped", "AbortError");
            const offset = pending.shift();
            if (offset == null) return;
            try {
              const rows = await fetchBatch(offset);
              byOffset.set(offset, rows);
              finished += Math.min(batchSize, Math.max(0, total - offset));
              showProgress();
            } catch (err) {
              if (ac.signal.aborted) throw err;
              failed.push(offset);
            }
          }
        };
        await Promise.all(
          Array.from({ length: Math.min(workers, Math.max(1, pending.length)) }, () => worker()),
        );
        return failed;
      };

      let failed = await runOffsets(offsets);
      if (failed.length && !ac.signal.aborted) {
        setProgress(
          `تلاش دوباره برای ${failed.length.toLocaleString("fa-IR")} دسته ناتمام`,
        );
        failed = await runOffsets(failed);
      }
      if (failed.length) {
        const m = `${failed.length.toLocaleString("fa-IR")} دسته پس از تلاش دوباره ناتمام ماند. تطبیق را دوباره اجرا کنید`;
        setMsg(m);
        props.onError?.(m);
        return;
      }

      const collected = offsets.flatMap((offset) => byOffset.get(offset) || []);
      setSayahRows(collected);
      setFailedTotal(collected.filter(needsSayahRetry).length);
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
      body: JSON.stringify(
        mostamari
          ? { action: "save", trId: props.trId }
          : { action: "save", trId: props.trId, rows },
      ),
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

  async function retryFailedSayah() {
    const ids = mostamari ? [] : sayahRows.filter(needsSayahRetry).map((row) => row.centerId);
    if (!mostamari && !ids.length) return;
    if (mostamari && failedTotal <= 0) return;
    sayahAbort.current?.abort();
    const ac = new AbortController();
    sayahAbort.current = ac;
    setRunning(true);
    props.onBusy?.(true);
    props.onError?.(null);
    setMsg(null);
    try {
      if (mostamari) {
        let remaining = failedTotal;
        const started = failedTotal;
        while (remaining > 0) {
          if (ac.signal.aborted) throw new DOMException("stopped", "AbortError");
          setProgress(
            `تلاش دوباره برای ردیف‌های ناموفق: ${(started - remaining).toLocaleString("fa-IR")} از ${started.toLocaleString("fa-IR")}`,
          );
          const res = await fetch(reviewUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: ac.signal,
            body: JSON.stringify({ action: "retry", trId: props.trId }),
          });
          const data = await res.json().catch(() => null);
          if (!res.ok || !data?.ok) {
            throw new Error(data?.message || "تلاش دوباره سیاح ناموفق بود");
          }
          const next = Number(data.remaining || 0);
          if (Number(data.checked || 0) === 0 || next >= remaining) {
            remaining = next;
            setFailedTotal(remaining);
            break;
          }
          remaining = next;
          setFailedTotal(remaining);
        }
        await loadMostamariFindingPages(resolvedPage, sayahPage);
        const stayedRes = await fetch(reviewUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "status", trId: props.trId }),
        });
        const stayedData = await stayedRes.json().catch(() => null);
        const stayed = Number(stayedData?.stayedCount || 0);
        setStayedTotal(stayed);
        props.onGateChange(false);
        setSayahSaved(false);
        props.onCheckedChange(true);
        setMsg("ردیف‌های ناموفق دوباره بررسی شد. نتیجه را ذخیره کنید");
        return;
      }
      const replaced = new Map<string, SayahRow>();
      for (let i = 0; i < ids.length; i += 40) {
        if (ac.signal.aborted) throw new DOMException("stopped", "AbortError");
        const chunk = ids.slice(i, i + 40);
        setProgress(
          `تلاش دوباره برای ردیف‌های ناموفق: ${Math.min(i + chunk.length, ids.length).toLocaleString("fa-IR")} از ${ids.length.toLocaleString("fa-IR")}`,
        );
        let lastError = "";
        let rows: SayahRow[] | null = null;
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            const res = await fetch(reviewUrl, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              signal: ac.signal,
              body: JSON.stringify({ action: "retry", trId: props.trId, ids: chunk }),
            });
            const data = await res.json().catch(() => null);
            if (res.ok && data?.ok) {
              rows = Array.isArray(data.rows) ? data.rows : [];
              break;
            }
            lastError = data?.message || "تلاش دوباره سیاح ناموفق بود";
          } catch (err) {
            if (ac.signal.aborted) throw err;
            lastError = err instanceof Error ? err.message : "خطای شبکه در تلاش دوباره سیاح";
          }
        }
        if (!rows) throw new Error(lastError || "تلاش دوباره سیاح ناموفق بود");
        for (const id of chunk) replaced.delete(id);
        for (const row of rows) replaced.set(row.centerId, row);
        const retried = new Set(chunk);
        setSayahRows((prev) => {
          const kept = prev.filter((row) => !retried.has(row.centerId));
          return [...kept, ...rows!];
        });
      }
      setSayahRows((prev) => {
        setFailedTotal(prev.filter(needsSayahRetry).length);
        return prev;
      });
      setSayahSaved(false);
      props.onCheckedChange(true);
      setMsg("ردیف‌های ناموفق دوباره بررسی شد. نتیجه را ذخیره کنید");
    } catch (err) {
      const stopped = ac.signal.aborted || (err instanceof DOMException && err.name === "AbortError");
      const m = stopped
        ? "تلاش دوباره سیاح متوقف شد"
        : err instanceof Error && err.message
          ? err.message
          : "خطای شبکه در تلاش دوباره سیاح";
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

  const resolvedRows = mostamari ? resolvedPageRows : sayahRows.filter((row) => !row.stayedMismatch);
  const stayedRows = mostamari ? stayedPageRows : sayahRows.filter((row) => row.stayedMismatch);
  const resolved = mostamari
    ? resolvedPageRows.filter((row) => row.resolvedByPreprocess).length
    : sayahRows.filter((row) => row.resolvedByPreprocess).length;
  const shebaFixed = mostamari
    ? 0
    : sayahRows.filter((row) => !row.stayedMismatch && row.label === "شبا").length;
  const ownerFixed = mostamari
    ? 0
    : sayahRows.filter((row) => !row.stayedMismatch && row.label === "نوع مالک").length;
  const stayed = mostamari ? stayedTotal : stayedRows.length;
  const fromPreprocess = (row: SayahRow) =>
    !!row.fromPreprocess || !!row.missingOrBroken || !!row.resolvedByPreprocess;
  const sayahTableRows = (rows: SayahRow[], page: number) =>
    (mostamari ? rows : rows.slice((page - 1) * pageSize, page * pageSize)).map((row) => ({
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
        {progress ? <p className="text-sm">{progress}</p> : null}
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
          onClick={() => void runSayah(false)}
        >
          {running ? <LoadingSpinner size="sm" inline /> : null}
          اجرای تطبیق سیاح
        </button>
        {!running && canResume ? (
          <button
            type="button"
            className="btn btn-ghost"
            disabled={locked || !preprocessReady}
            onClick={() => void runSayah(true)}
          >
            ادامه تطبیق سیاح
          </button>
        ) : null}
        {running ? (
          <button type="button" className="btn btn-ghost" onClick={stopSayah}>
            توقف
          </button>
        ) : null}
        {!running && (mostamari ? failedTotal > 0 : sayahRows.some(needsSayahRetry)) ? (
          <button
            type="button"
            className="btn btn-ghost"
            disabled={locked}
            onClick={() => void retryFailedSayah()}
          >
            تلاش دوباره برای ناموفق‌ها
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
      {progress ? <p className="text-sm">{progress}</p> : null}
      {msg ? <p className="text-sm leading-7">{msg}</p> : null}
      {sayahDone ? (
        <p className="text-sm leading-7 rounded-xl border border-[var(--line)] bg-[var(--paper)] px-3 py-2">
          {mostamari ? (
            <>
              از {centerCount.toLocaleString("fa-IR")} شخص،{" "}
              {resolvedTotal.toLocaleString("fa-IR")} یافته رفع شد و{" "}
              {stayed.toLocaleString("fa-IR")} مورد همچنان مغایرت دارد.
              {failedTotal
                ? ` ${failedTotal.toLocaleString("fa-IR")} مورد پاسخ سیاح نگرفت.`
                : ""}
            </>
          ) : centerCount > 0 ? (
            <>
              از {centerCount.toLocaleString("fa-IR")} مرکز، پس از پیش‌پردازش{" "}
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
      {sayahDone ? (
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
              totalPages={Math.max(1, Math.ceil((mostamari ? resolvedTotal : resolvedRows.length) / pageSize))}
              total={mostamari ? resolvedTotal : resolvedRows.length}
              pageSize={pageSize}
              onPageChange={(page) => {
                setResolvedPage(page);
                if (mostamari) void loadMostamariFindingPages(page, sayahPage);
              }}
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
              totalPages={Math.max(1, Math.ceil((mostamari ? stayedTotal : stayedRows.length) / pageSize))}
              total={mostamari ? stayedTotal : stayedRows.length}
              pageSize={pageSize}
              onPageChange={(page) => {
                setSayahPage(page);
                if (mostamari) void loadMostamariFindingPages(resolvedPage, page);
              }}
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
