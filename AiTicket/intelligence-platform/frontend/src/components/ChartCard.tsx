"use client";

import { createContext, useContext, useId } from "react";
import { cn } from "@/lib/utils";

const ChartTitleContext = createContext<string | undefined>(undefined);

export function useChartTitle() {
  return useContext(ChartTitleContext);
}

export function ChartCard({
  title,
  subtitle,
  children,
  action,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  action?: React.ReactNode;
}) {
  const titleId = useId();
  return (
    <ChartTitleContext.Provider value={title}>
      <section
        aria-labelledby={titleId}
        className={cn("rounded-lg border border-[var(--border)] bg-white p-4")}
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <h3 id={titleId} className="text-sm font-semibold text-slate-900">
              {title}
            </h3>
            {subtitle ? <p className="mt-1 text-xs text-[var(--muted)]">{subtitle}</p> : null}
          </div>
          {action}
        </div>
        {children}
      </section>
    </ChartTitleContext.Provider>
  );
}
