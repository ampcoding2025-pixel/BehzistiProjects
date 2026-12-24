"use client";

export type OpenSupplyTxnView = {
  transactionId: number;
  family: "yarane" | "mostamari";
  title: string;
  currentStepLabel: string;
  createdByName: string;
  href: string;
  openCount: number;
};

export function OpenSupplyTxnModal({
  open,
  onClose,
  onOpen,
}: {
  open: OpenSupplyTxnView | null;
  onClose: () => void;
  onOpen: (href: string) => void;
}) {
  if (!open) return null;
  const familyFa = open.family === "mostamari" ? "مستمری" : "یارانه";
  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="open-supply-txn-title"
      onClick={onClose}
    >
      <div
        className="panel w-full max-w-lg p-5 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <h3
          id="open-supply-txn-title"
          className="font-[family-name:var(--font-display)] text-xl"
        >
          تراکنش باز برای این محل تأمین
        </h3>
        <p className="text-sm leading-7">
          این محل تأمین یک تراکنش باز دارد که هنوز به آخرین مرحله نرسیده است.
          تا پایان آن تراکنش، ایجاد تراکنش جدید ممکن نیست.
        </p>
        <button
          type="button"
          className="w-full rounded-xl border border-[var(--line)] bg-[var(--paper-2)] px-3 py-3 text-right"
          onClick={() => onOpen(open.href)}
        >
          <div className="font-medium">
            {familyFa} #{open.transactionId.toLocaleString("fa-IR")}
            {open.title ? ` · ${open.title}` : ""}
          </div>
          <div className="mt-1 text-sm text-[var(--ink-soft)]">
            مرحله فعلی: {open.currentStepLabel || "—"}
          </div>
          <div className="mt-1 text-sm">
            ایجادکننده: {open.createdByName || "نامشخص"}
          </div>
          {open.openCount > 1 ? (
            <div className="mt-1 text-xs text-[var(--ink-soft)]">
              {(open.openCount - 1).toLocaleString("fa-IR")} تراکنش باز دیگر هم برای این محل تأمین هست.
            </div>
          ) : null}
          <div className="mt-2 text-xs text-[var(--accent)]">برای باز کردن این تراکنش کلیک کنید</div>
        </button>
        <div className="flex flex-wrap gap-2 justify-end">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            بستن
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => onOpen(open.href)}
          >
            باز کردن تراکنش
          </button>
        </div>
      </div>
    </div>
  );
}
