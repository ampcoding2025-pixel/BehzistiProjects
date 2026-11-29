"use client";

import { Wand2 } from "lucide-react";
import { cn } from "@/lib/utils";

export function MagicPenButton({
  title,
  onClick,
  busy,
  className,
  nested = false,
  tone = "teal",
  size = "md",
}: {
  title: string;
  onClick?: (e: React.MouseEvent | React.KeyboardEvent) => void;
  busy?: boolean;
  className?: string;
  /** Use when placed inside another clickable card to avoid nested buttons. */
  nested?: boolean;
  tone?: "teal" | "rose";
  size?: "sm" | "md";
}) {
  const classes = cn(
    "inline-flex items-center justify-center rounded-full border shadow-sm transition",
    size === "sm" ? "h-7 w-7" : "h-8 w-8",
    tone === "rose"
      ? "border-rose-300/60 bg-rose-50 text-rose-700 hover:bg-rose-100 hover:text-rose-900"
      : "border-teal-700/25 bg-teal-50 text-teal-800 hover:bg-teal-100 hover:text-teal-950",
    busy && "cursor-wait opacity-60",
    className,
  );

  const handle = (e: React.MouseEvent | React.KeyboardEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (busy) return;
    onClick?.(e);
  };

  const icon = (
    <Wand2 className={cn(size === "sm" ? "h-3.5 w-3.5" : "h-4 w-4", busy && "animate-pulse")} aria-hidden />
  );

  if (nested) {
    return (
      <span
        role="button"
        tabIndex={busy ? -1 : 0}
        title={title}
        aria-label={title}
        aria-disabled={busy || undefined}
        className={classes}
        onClick={handle}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") handle(e);
        }}
      >
        {icon}
      </span>
    );
  }

  return (
    <button type="button" title={title} aria-label={title} disabled={busy} onClick={handle} className={classes}>
      {icon}
    </button>
  );
}
