"use client";

import { useState, type FormEvent } from "react";

export type VisitorInfo = {
  name: string;
  contact: string;
};

type Props = {
  dir?: "rtl" | "ltr";
  title?: string;
  nameLabel?: string;
  contactLabel?: string;
  submitLabel?: string;
  doneLabel?: string;
  initial?: Partial<VisitorInfo>;
  completed?: boolean;
  onSubmit: (info: VisitorInfo) => void;
};

export function CollectVisitorForm({
  dir = "rtl",
  title,
  nameLabel,
  contactLabel,
  submitLabel,
  doneLabel,
  initial,
  completed = false,
  onSubmit,
}: Props) {
  const fa = dir === "rtl";
  const [name, setName] = useState(initial?.name || "");
  const [contact, setContact] = useState(initial?.contact || "");
  const [error, setError] = useState<string | null>(null);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const n = name.trim();
    const c = contact.trim();
    if (n.length < 2 || c.length < 3) {
      setError(
        fa
          ? "نام و اطلاعات تماس را کامل وارد کنید."
          : "Please enter your name and contact details.",
      );
      return;
    }
    setError(null);
    onSubmit({ name: n, contact: c });
  }

  if (completed) {
    return (
      <div className="cv-form cv-form--done" dir={dir} data-testid="collect-form-done">
        <span>
          {doneLabel ||
            (fa
              ? `اطلاعات ثبت شد${initial?.name ? ` — ${initial.name}` : ""}`
              : `Details saved${initial?.name ? ` — ${initial.name}` : ""}`)}
        </span>
      </div>
    );
  }

  return (
    <form
      className="cv-form"
      dir={dir}
      data-testid="collect-form"
      onSubmit={handleSubmit}
    >
      <strong className="cv-form__title">
        {title ||
          (fa ? "اطلاعات تماس مراجع" : "Visitor contact details")}
      </strong>
      <div className="cv-form__row">
        <label>
          {nameLabel || (fa ? "نام و نام خانوادگی" : "Full name")}
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoComplete="name"
            required
          />
        </label>
        <label>
          {contactLabel || (fa ? "تلفن یا ایمیل" : "Phone or email")}
          <input
            value={contact}
            onChange={(e) => setContact(e.target.value)}
            autoComplete="tel"
            required
          />
        </label>
      </div>
      {error ? (
        <p className="cv-form__error" role="alert">
          {error}
        </p>
      ) : null}
      <button type="submit" className="cv-form__submit">
        {submitLabel || (fa ? "ثبت و ادامه" : "Save & continue")}
      </button>
    </form>
  );
}
