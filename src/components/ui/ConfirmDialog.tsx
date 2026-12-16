import React, { useEffect, useRef } from 'react';
import { AlertTriangle, Copy, X } from 'lucide-react';
import { Button, Card } from './primitives';

interface ConfirmDialogProps {
  open: boolean;
  variant?: 'danger' | 'warning' | 'primary';
  title: string;
  targetName?: string;
  description: string;
  consequence?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  loading?: boolean;
  onCancel: () => void;
  onConfirm: () => void | Promise<void>;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  variant = 'danger',
  title,
  targetName,
  description,
  consequence,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  loading = false,
  onCancel,
  onConfirm,
}) => {
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    cancelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !loading) {
        onCancel();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, loading, onCancel]);

  if (!open) return null;

  const Icon = variant === 'primary' ? Copy : AlertTriangle;
  const iconColor =
    variant === 'danger'
      ? 'text-[#EF4444]'
      : variant === 'warning'
      ? 'text-[#F59E0B]'
      : 'text-[#C4F82A]';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      aria-describedby="confirm-dialog-desc"
      onClick={() => {
        if (!loading) onCancel();
      }}
    >
      <Card
        className="w-full max-w-md p-5 space-y-4 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#262A32] pb-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Icon className={`h-5 w-5 shrink-0 ${iconColor}`} />
            <h2 id="confirm-dialog-title" className="text-base font-semibold text-[#F4F5F7]">
              {title}
            </h2>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={onCancel}
            aria-label="Close confirmation dialog"
            className="p-1.5 rounded-lg text-[#9CA3AF] hover:bg-[#1C1F25] hover:text-[#F4F5F7] shrink-0 cursor-pointer disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div id="confirm-dialog-desc" className="space-y-2.5 text-sm">
          {targetName && (
            <p className="rounded-lg border border-[#262A32] bg-[#0D0E10] px-3 py-2 font-semibold text-[#F4F5F7]">
              {targetName}
            </p>
          )}
          <p className="text-[#F4F5F7] leading-relaxed">{description}</p>
          {consequence && (
            <p className="text-xs text-[#9CA3AF] leading-relaxed">{consequence}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-[#262A32]">
          <Button
            ref={cancelRef}
            type="button"
            variant="secondary"
            size="sm"
            disabled={loading}
            onClick={onCancel}
          >
            {cancelLabel}
          </Button>
          <Button
            type="button"
            variant={variant === 'danger' ? 'danger' : 'primary'}
            size="sm"
            disabled={loading}
            onClick={() => void onConfirm()}
          >
            {loading ? 'Processing…' : confirmLabel}
          </Button>
        </div>
      </Card>
    </div>
  );
};
