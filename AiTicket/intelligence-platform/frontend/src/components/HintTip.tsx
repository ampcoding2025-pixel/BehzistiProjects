"use client";

import { HelpCircle } from "lucide-react";
import { useId, useState } from "react";
import { cn } from "@/lib/utils";

/** Visible Persian help bubble (hover / focus / tap). */
export function HintTip({
  text,
  className,
  align = "end",
}: {
  text: string;
  className?: string;
  align?: "start" | "end";
}) {
  const id = useId();
  const [open, setOpen] = useState(false);

  return (
    <span
      className={cn("relative inline-flex", className)}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
    >
      <button
        type="button"
        aria-describedby={open ? id : undefined}
        aria-label="راهنما"
        className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-500 hover:bg-slate-50 hover:text-slate-800"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen((v) => !v);
        }}
      >
        <HelpCircle className="h-3.5 w-3.5" aria-hidden />
      </button>
      {open ? (
        <span
          id={id}
          role="tooltip"
          className={cn(
            "absolute z-40 mt-1 w-64 rounded-md border border-slate-200 bg-white px-3 py-2 text-[11px] leading-5 text-slate-700 shadow-md",
            "top-full",
            align === "end" ? "left-0" : "right-0",
          )}
        >
          {text}
        </span>
      ) : null}
    </span>
  );
}
