"use client";

import { type FormEvent, useState } from "react";
import { RequestWorkflowStepper } from "@/components/dashboard/RequestWorkflowStepper";
import {
  didbanFlowFiveLanes,
  didbanFlowTemplates,
  didbanWorkflowSnapshotDate,
} from "@/data/didehbanWorkflow";
import { formatFaNumber } from "@/lib/utils";

export default function DidehbanWorkflowPage() {
  const [cookieInput, setCookieInput] = useState("");
  const [cookieId, setCookieId] = useState<number | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);

  function submitLookup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = Number(cookieInput);
    if (!Number.isSafeInteger(value) || value <= 0) {
      setLookupError("شناسه پرونده باید یک عدد صحیح مثبت باشد.");
      return;
    }

    setLookupError(null);
    setCookieId(value);
  }

  const mainFlow = didbanFlowTemplates.find((flow) => flow.id === 5)!;

  return (
    <div className="space-y-5">
      <section className="rounded-xl border border-[var(--border)] bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-3xl">
            <p className="text-xs font-semibold text-[var(--brand)]">مدل فرایند دیده‌بان</p>
            <h1 className="mt-1 text-xl font-bold text-slate-950">گردش‌کار درخواست و نقش‌ها</h1>
            <p className="mt-2 text-sm leading-7 text-slate-600">
              مسیر ثبت تا پیگیری را بر اساس قالب فعال «سه سطحی» و انتقال‌وضعیت‌های تعریف‌شده در
              Didban ببینید. برای یک پرونده مشخص نیز می‌توانید شناسه CookieId را جست‌وجو کنید.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <a
              href="/didehban-flow-5.bpmn"
              download
              className="inline-flex items-center rounded-md bg-[var(--brand)] px-3 py-2 text-sm font-semibold text-white hover:opacity-90"
            >
              دانلود BPMN XML
            </a>
            <a
              href="/didehban-flow-5.mmd"
              download
              className="inline-flex items-center rounded-md border border-[var(--border)] px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              دانلود Mermaid
            </a>
            <a
              href="https://demo.bpmn.io/"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center rounded-md border border-[var(--border)] px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              باز کردن bpmn.io
            </a>
          </div>
        </div>
        <p className="mt-3 text-xs text-slate-500">
          تصویر داده: {didbanWorkflowSnapshotDate} · منبع: Flow، FlowNode، Role، Cookie و
          CookieStatus به‌صورت فقط‌خواندنی
        </p>
      </section>

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="قالب‌های گردش‌کار">
        {didbanFlowTemplates.map((flow) => (
          <article
            key={flow.id}
            className={`rounded-lg border bg-white p-4 ${
              flow.id === mainFlow.id ? "border-[var(--brand)] ring-1 ring-[var(--brand)]" : "border-[var(--border)]"
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900">{flow.name}</h2>
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                  flow.active ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"
                }`}
              >
                {flow.active ? "فعال" : "غیرفعال"}
              </span>
            </div>
            <p className="mt-2 text-xs text-slate-500">
              FlowId {formatFaNumber(flow.id)}
              {flow.isDefault ? " · پیش‌فرض پیکربندی" : ""}
            </p>
            <p className="mt-3 text-lg font-bold tabular-nums text-slate-900">
              {formatFaNumber(flow.cookieCount)}
              <span className="ms-1 text-xs font-normal text-slate-500">پرونده در snapshot</span>
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {formatFaNumber(flow.nodeCount)} گره FlowNode
            </p>
            {flow.id === mainFlow.id ? (
              <p className="mt-2 text-xs text-[var(--brand)]">پرتعدادترین قالب فعال</p>
            ) : null}
          </article>
        ))}
      </section>

      <section className="rounded-xl border border-[var(--border)] bg-white p-5">
        <div className="mb-4">
          <h2 className="text-base font-bold text-slate-900">خطوط نقش در FlowId 5 · سه سطحی</h2>
          <p className="mt-1 text-xs leading-6 text-slate-500">
            هر کارت یک انتقال مجاز ثبت‌شده در FlowNode است، نه تضمین اینکه همه پرونده‌ها دقیقاً همین
            توالی را طی می‌کنند. پیشوند خط تیره از نام نقش‌های منبع برای خوانایی حذف شده است.
          </p>
        </div>

        <div className="space-y-3">
          {didbanFlowFiveLanes.map((lane, index) => (
            <article key={lane.id} className="overflow-hidden rounded-lg border border-slate-200">
              <div className="grid md:grid-cols-[13rem_minmax(0,1fr)]">
                <header className="border-b border-slate-200 bg-slate-50 p-3 md:border-b-0 md:border-e">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                    Lane {formatFaNumber(index + 1)}
                  </p>
                  <h3 className="mt-1 text-sm font-bold text-slate-900">{lane.name}</h3>
                  <p className="mt-1 text-xs leading-5 text-slate-500">{lane.summary}</p>
                  <p className="mt-2 text-[11px] font-semibold text-[var(--brand)]">
                    {formatFaNumber(lane.transitions.length)} انتقال
                  </p>
                </header>
                <div className="p-3">
                  <div className="flex flex-wrap gap-2">
                    {lane.transitions.slice(0, 3).map((transition, transitionIndex) => (
                      <span
                        key={`${transition.from}-${transition.to}-${transitionIndex}`}
                        className="inline-flex items-center gap-2 rounded-md bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700"
                        dir="rtl"
                      >
                        <span>{transition.from}</span>
                        <span className="font-bold text-[var(--brand)]" aria-hidden="true">
                          ←
                        </span>
                        <span className="font-semibold">{transition.to}</span>
                      </span>
                    ))}
                    {lane.transitions.length > 3 ? (
                      <span className="self-center text-xs text-slate-500">
                        و {formatFaNumber(lane.transitions.length - 3)} انتقال دیگر
                      </span>
                    ) : null}
                  </div>
                  <details className="mt-3 border-t border-slate-100 pt-2">
                    <summary className="cursor-pointer text-xs font-semibold text-[var(--brand)]">
                      نمایش همه انتقال‌های این نقش ({formatFaNumber(lane.transitions.length)})
                    </summary>
                    <ol className="mt-2 grid gap-1.5 sm:grid-cols-2">
                      {lane.transitions.map((transition, transitionIndex) => (
                        <li
                          key={`${transition.from}-${transition.to}-${transitionIndex}`}
                          className="flex items-start gap-2 rounded bg-slate-50 px-2.5 py-2 text-xs text-slate-700"
                          dir="rtl"
                        >
                          <span className="shrink-0 font-semibold text-[var(--brand)]">
                            {formatFaNumber(transitionIndex + 1)}.
                          </span>
                          <span>
                            {transition.from}
                            <span className="mx-1 font-bold">←</span>
                            <strong>{transition.to}</strong>
                          </span>
                        </li>
                      ))}
                    </ol>
                  </details>
                </div>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="rounded-xl border border-[var(--border)] bg-white p-5">
        <h2 className="text-base font-bold text-slate-900">بررسی مسیر یک پرونده</h2>
        <p className="mt-1 text-xs leading-6 text-slate-500">
          شناسه CookieId را وارد کنید تا گام‌های همان پرونده از API فقط‌خواندنی نمایش داده شود.
        </p>
        <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={submitLookup}>
          <label className="grid gap-1 text-xs font-semibold text-slate-700" htmlFor="workflow-cookie-id">
            شناسه پرونده
            <input
              id="workflow-cookie-id"
              type="number"
              min="1"
              step="1"
              inputMode="numeric"
              value={cookieInput}
              onChange={(event) => setCookieInput(event.target.value)}
              className="h-10 w-56 rounded-md border border-slate-300 px-3 text-sm font-normal text-slate-900 outline-none focus:border-[var(--brand)] focus:ring-2 focus:ring-[var(--brand)]/15"
              placeholder="مثلاً 123456"
              required
            />
          </label>
          <button
            type="submit"
            className="h-10 rounded-md bg-slate-900 px-4 text-sm font-semibold text-white hover:bg-slate-700"
          >
            نمایش مسیر
          </button>
        </form>
        {lookupError ? (
          <p className="mt-2 text-xs font-medium text-red-700" role="alert">
            {lookupError}
          </p>
        ) : null}
        {cookieId ? (
          <div className="mt-4">
            <RequestWorkflowStepper key={cookieId} cookieId={cookieId} />
          </div>
        ) : (
          <p className="mt-3 text-xs text-slate-500">مسیر پرونده پس از جست‌وجو در اینجا نمایش داده می‌شود.</p>
        )}
      </section>

      <aside className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-xs leading-6 text-amber-950">
        <strong>نکته درباره پایان پرونده:</strong> خروجی‌های FlowNode و جدول TerminalStatus به‌تنهایی
        معیار قطعی بسته‌شدن نیستند. در تحلیل فعلی، ثبت شدن CookieFinishTime نشانه پایان پرونده است؛
        تعیین معنای رسمی وضعیت‌های نهایی هنوز نیازمند تأیید مالک فرایند است.
      </aside>
    </div>
  );
}
