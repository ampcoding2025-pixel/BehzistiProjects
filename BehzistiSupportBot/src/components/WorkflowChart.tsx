"use client";

import { useMemo, useState, type FormEvent } from "react";
import type {
  WorkflowChart as WorkflowChartData,
  WorkflowFormField,
} from "@/lib/workflows";

type Props = {
  workflow: WorkflowChartData;
  dir?: "rtl" | "ltr";
};

type FormValues = Record<string, string | boolean>;

function emptyValues(fields: WorkflowFormField[]): FormValues {
  const values: FormValues = {};
  for (const f of fields) {
    values[f.id] = f.type === "checkbox" ? false : "";
  }
  return values;
}

function FieldInput({
  field,
  value,
  onChange,
}: {
  field: WorkflowFormField;
  value: string | boolean;
  onChange: (next: string | boolean) => void;
}) {
  const id = `wf-field-${field.id}`;
  if (field.type === "checkbox") {
    return (
      <label className="wf-form__check" htmlFor={id}>
        <input
          id={id}
          type="checkbox"
          checked={Boolean(value)}
          onChange={(e) => onChange(e.target.checked)}
        />
        <span>{field.label}</span>
      </label>
    );
  }
  if (field.type === "select") {
    return (
      <label className="wf-form__field" htmlFor={id}>
        <span>
          {field.label}
          {field.required ? <em aria-hidden="true"> *</em> : null}
        </span>
        <select
          id={id}
          value={String(value ?? "")}
          required={field.required}
          onChange={(e) => onChange(e.target.value)}
        >
          <option value="">—</option>
          {(field.options || []).map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        {field.help ? <small>{field.help}</small> : null}
      </label>
    );
  }
  if (field.type === "textarea") {
    return (
      <label className="wf-form__field" htmlFor={id}>
        <span>
          {field.label}
          {field.required ? <em aria-hidden="true"> *</em> : null}
        </span>
        <textarea
          id={id}
          rows={3}
          value={String(value ?? "")}
          required={field.required}
          placeholder={field.placeholder}
          onChange={(e) => onChange(e.target.value)}
        />
        {field.help ? <small>{field.help}</small> : null}
      </label>
    );
  }
  return (
    <label className="wf-form__field" htmlFor={id}>
      <span>
        {field.label}
        {field.required ? <em aria-hidden="true"> *</em> : null}
      </span>
      <input
        id={id}
        type="text"
        value={String(value ?? "")}
        required={field.required}
        placeholder={field.placeholder}
        onChange={(e) => onChange(e.target.value)}
      />
      {field.help ? <small>{field.help}</small> : null}
    </label>
  );
}

export function WorkflowChart({ workflow, dir = "rtl" }: Props) {
  const stepById = new Map(workflow.steps.map((s) => [s.id, s]));
  const edgeLabels = new Map<string, string>();
  for (const e of workflow.edges || []) {
    if (e.label) edgeLabels.set(`${e.from}->${e.to}`, e.label);
  }

  const sequence = workflow.steps;
  const form = workflow.form;

  const [mode, setMode] = useState<"chart" | "form" | "done">("chart");
  const [pageIndex, setPageIndex] = useState(0);
  const [values, setValues] = useState<FormValues>(() => {
    if (!form) return {};
    const all: FormValues = {};
    for (const page of form.pages) Object.assign(all, emptyValues(page.fields));
    return all;
  });
  const [error, setError] = useState<string | null>(null);

  const page = form?.pages[pageIndex];
  const totalPages = form?.pages.length || 0;

  const activeStepId = page?.stepId;
  const progressLabel = useMemo(() => {
    if (!form || !page) return "";
    return `${pageIndex + 1} / ${totalPages}`;
  }, [form, page, pageIndex, totalPages]);

  function validatePage(): boolean {
    if (!page) return true;
    for (const f of page.fields) {
      if (!f.required) continue;
      const v = values[f.id];
      if (f.type === "checkbox") {
        if (!v) {
          setError(dir === "rtl" ? "لطفاً موارد الزامی را تکمیل کنید." : "Please complete required fields.");
          return false;
        }
      } else if (!String(v ?? "").trim()) {
        setError(dir === "rtl" ? "لطفاً موارد الزامی را تکمیل کنید." : "Please complete required fields.");
        return false;
      }
    }
    setError(null);
    return true;
  }

  function onStart() {
    if (!form) return;
    setMode("form");
    setPageIndex(0);
    setError(null);
  }

  function onNext(e: FormEvent) {
    e.preventDefault();
    if (!form || !validatePage()) return;
    if (pageIndex >= totalPages - 1) {
      setMode("done");
      return;
    }
    setPageIndex((i) => i + 1);
  }

  function onBack() {
    setError(null);
    setPageIndex((i) => Math.max(0, i - 1));
  }

  function onRestart() {
    if (!form) return;
    const all: FormValues = {};
    for (const p of form.pages) Object.assign(all, emptyValues(p.fields));
    setValues(all);
    setPageIndex(0);
    setMode("chart");
    setError(null);
  }

  return (
    <div
      className="wf-chart"
      dir={dir}
      data-testid="workflow-chart"
      aria-label={workflow.title}
    >
      <div className="wf-chart__head">
        <strong className="wf-chart__title">{workflow.title}</strong>
        {workflow.source ? (
          <span className="wf-chart__source">{workflow.source}</span>
        ) : null}
      </div>

      {mode === "chart" ? (
        <>
          <ol className="wf-chart__flow">
            {sequence.map((step, index) => {
              const next = sequence[index + 1];
              const label = next
                ? edgeLabels.get(`${step.id}->${next.id}`)
                : undefined;
              return (
                <li key={step.id} className="wf-chart__item">
                  <div className="wf-chart__node">
                    <span className="wf-chart__index" aria-hidden="true">
                      {index + 1}
                    </span>
                    <div className="wf-chart__body">
                      <strong>{step.title}</strong>
                      {step.detail ? <p>{step.detail}</p> : null}
                    </div>
                  </div>
                  {next ? (
                    <div className="wf-chart__arrow" aria-hidden="true">
                      <span className="wf-chart__arrow-line" />
                      {label ? (
                        <span className="wf-chart__arrow-label">{label}</span>
                      ) : null}
                      <span className="wf-chart__arrow-head" />
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ol>
          {workflow.edges?.some((e) => e.label) ? (
            <ul className="wf-chart__branches">
              {workflow.edges
                .filter(
                  (e) => e.label && stepById.has(e.from) && stepById.has(e.to),
                )
                .map((e) => (
                  <li key={`${e.from}-${e.to}-${e.label}`}>
                    <strong>{stepById.get(e.from)?.title}</strong>
                    <span> → </span>
                    <strong>{stepById.get(e.to)?.title}</strong>
                    <em> ({e.label})</em>
                  </li>
                ))}
            </ul>
          ) : null}
          {form ? (
            <div className="wf-chart__actions">
              <button
                type="button"
                className="wf-chart__start"
                data-testid="workflow-start"
                onClick={onStart}
              >
                {form.startLabel}
              </button>
              {form.description ? (
                <span className="wf-chart__start-hint">{form.description}</span>
              ) : null}
            </div>
          ) : null}
        </>
      ) : null}

      {mode === "form" && form && page ? (
        <form
          className="wf-form"
          data-testid="workflow-form"
          onSubmit={onNext}
        >
          <div className="wf-form__progress" aria-live="polite">
            <span>{progressLabel}</span>
            <div className="wf-form__bar">
              <i style={{ width: `${((pageIndex + 1) / totalPages) * 100}%` }} />
            </div>
          </div>
          <div className="wf-form__page-head">
            <strong>{page.title}</strong>
            {page.description ? <p>{page.description}</p> : null}
            {activeStepId ? (
              <span className="wf-form__step-tag">
                {stepById.get(activeStepId)?.title || activeStepId}
              </span>
            ) : null}
          </div>
          <div className="wf-form__fields">
            {page.fields.map((field) => (
              <FieldInput
                key={field.id}
                field={field}
                value={values[field.id]}
                onChange={(next) =>
                  setValues((prev) => ({ ...prev, [field.id]: next }))
                }
              />
            ))}
          </div>
          {error ? (
            <p className="wf-form__error" role="alert">
              {error}
            </p>
          ) : null}
          <div className="wf-form__nav">
            <button
              type="button"
              className="wf-form__btn wf-form__btn--ghost"
              onClick={pageIndex === 0 ? onRestart : onBack}
            >
              {pageIndex === 0
                ? dir === "rtl"
                  ? "بستن"
                  : "Close"
                : form.backLabel}
            </button>
            <button type="submit" className="wf-form__btn wf-form__btn--primary">
              {pageIndex >= totalPages - 1 ? form.submitLabel : form.nextLabel}
            </button>
          </div>
        </form>
      ) : null}

      {mode === "done" && form ? (
        <div className="wf-form wf-form--done" data-testid="workflow-form-done">
          <strong>{form.doneTitle}</strong>
          <p>{form.doneMessage}</p>
          <ul className="wf-form__summary">
            {Object.entries(values)
              .filter(([, v]) => v !== "" && v !== false)
              .slice(0, 12)
              .map(([k, v]) => (
                <li key={k}>
                  <span>{k}</span>
                  <strong>{typeof v === "boolean" ? "✓" : String(v)}</strong>
                </li>
              ))}
          </ul>
          <div className="wf-form__nav">
            <button
              type="button"
              className="wf-form__btn wf-form__btn--primary"
              onClick={onRestart}
            >
              {dir === "rtl" ? "بازگشت به نمودار" : "Back to chart"}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
