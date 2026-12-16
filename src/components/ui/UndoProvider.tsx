import React, { createContext, useCallback, useContext, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, RotateCcw, X } from 'lucide-react';

export interface ToastOptions {
  message: string;
  tone?: 'info' | 'success' | 'error';
  undoLabel?: string;
  onUndo?: () => Promise<void> | void;
}

interface ActiveToast extends ToastOptions {
  id: number;
}

interface UndoContextValue {
  showToast: (opts: ToastOptions) => void;
}

const UndoContext = createContext<UndoContextValue>({
  showToast: () => {},
});

export function useUndoToast() {
  return useContext(UndoContext);
}

export const UndoProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toast, setToast] = useState<ActiveToast | null>(null);
  const [undoing, setUndoing] = useState(false);
  const timerRef = useRef<number | null>(null);
  const nextId = useRef(1);

  const dismiss = useCallback(() => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setToast(null);
  }, []);

  const showToast = useCallback(
    (opts: ToastOptions) => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
      const id = nextId.current++;
      setToast({ ...opts, id });
      timerRef.current = window.setTimeout(() => {
        setToast((cur) => (cur?.id === id ? null : cur));
      }, 8000);
    },
    []
  );

  const handleUndo = async () => {
    if (!toast?.onUndo || undoing) return;
    setUndoing(true);
    try {
      await toast.onUndo();
      dismiss();
    } catch (err) {
      setToast({
        id: nextId.current++,
        tone: 'error',
        message: err instanceof Error ? err.message : 'Unable to undo action',
      });
    } finally {
      setUndoing(false);
    }
  };

  return (
    <UndoContext.Provider value={{ showToast }}>
      {children}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 md:bottom-6 right-3 left-3 sm:left-auto sm:right-6 z-50 flex items-center justify-between gap-3 rounded-xl border border-[#262A32] bg-[#1C1F25] px-4 py-3 text-xs text-[#F4F5F7] shadow-2xl sm:max-w-md"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {toast.tone === 'error' ? (
              <AlertCircle className="h-4 w-4 text-[#EF4444] shrink-0" />
            ) : (
              <CheckCircle2 className="h-4 w-4 text-[#C4F82A] shrink-0" />
            )}
            <span className="font-medium leading-snug">{toast.message}</span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {toast.onUndo && (
              <button
                type="button"
                disabled={undoing}
                onClick={() => void handleUndo()}
                className="inline-flex items-center gap-1 rounded-lg border border-[#C4F82A]/40 bg-[#C4F82A]/15 px-2.5 py-1 text-xs font-semibold text-[#C4F82A] hover:bg-[#C4F82A]/25 cursor-pointer disabled:opacity-50"
              >
                <RotateCcw className="h-3 w-3" />
                <span>{undoing ? 'Undoing…' : toast.undoLabel ?? 'Undo'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={dismiss}
              aria-label="Dismiss notification"
              className="p-1 rounded-md text-[#9CA3AF] hover:text-[#F4F5F7] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </UndoContext.Provider>
  );
};
