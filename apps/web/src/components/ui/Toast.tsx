import React, { useEffect, useState } from 'react';
import { CheckCircle2, XCircle, Info, X } from 'lucide-react';

export type ToastKind = 'success' | 'error' | 'info';

interface ToastItem {
  id: number;
  kind: ToastKind;
  message: string;
}

const TOAST_EVENT = 'edupoint:toast';
let nextToastId = 1;

function emitToast(kind: ToastKind, message: string) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<ToastItem>(TOAST_EVENT, {
      detail: { id: nextToastId++, kind, message },
    }),
  );
}

export const toast = {
  success: (message: string) => emitToast('success', message),
  error: (message: string) => emitToast('error', message),
  info: (message: string) => emitToast('info', message),
};

export const ToastContainer: React.FC = () => {
  const [items, setItems] = useState<ToastItem[]>([]);

  useEffect(() => {
    const handler = (event: Event) => {
      const custom = event as CustomEvent<ToastItem>;
      const item = custom.detail;
      if (!item?.message) return;
      setItems((prev) => [...prev.slice(-3), item]);
      window.setTimeout(() => {
        setItems((prev) => prev.filter((x) => x.id !== item.id));
      }, 3600);
    };
    window.addEventListener(TOAST_EVENT, handler);
    return () => window.removeEventListener(TOAST_EVENT, handler);
  }, []);

  if (!items.length) return null;

  return (
    <div
      aria-live="polite"
      className="fixed top-4 right-4 z-[9999] flex flex-col gap-2.5 max-w-sm w-full pointer-events-none px-4 sm:px-0"
    >
      {items.map((item) => {
        const styles =
          item.kind === 'success'
            ? 'border-emerald-200 bg-emerald-50/95 text-emerald-900'
            : item.kind === 'error'
              ? 'border-rose-200 bg-rose-50/95 text-rose-900'
              : 'border-sky-200 bg-sky-50/95 text-sky-900';
        const Icon =
          item.kind === 'success' ? CheckCircle2 : item.kind === 'error' ? XCircle : Info;
        const iconColor =
          item.kind === 'success'
            ? 'text-emerald-600'
            : item.kind === 'error'
              ? 'text-rose-600'
              : 'text-sky-600';

        return (
          <div
            key={item.id}
            role="status"
            className={`pointer-events-auto flex items-start gap-2.5 rounded-xl border px-3.5 py-3 shadow-lg backdrop-blur-sm text-xs sm:text-sm font-medium transition-all ${styles}`}
          >
            <Icon className={`h-4 w-4 shrink-0 mt-0.5 ${iconColor}`} />
            <p className="flex-1 leading-snug">{item.message}</p>
            <button
              type="button"
              onClick={() => setItems((prev) => prev.filter((x) => x.id !== item.id))}
              aria-label="Đóng thông báo"
              className="rounded p-0.5 opacity-60 hover:opacity-100 transition-opacity"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
