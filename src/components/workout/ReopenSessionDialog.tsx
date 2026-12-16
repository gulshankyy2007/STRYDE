import React, { useEffect, useState } from 'react';
import { RotateCcw, X } from 'lucide-react';
import { Button, Card } from '../ui/primitives';

interface ReopenSessionDialogProps {
  open: boolean;
  sessionTitle: string;
  sessionDate: string;
  loading?: boolean;
  onCancel: () => void;
  onConfirm: (destination: 'in_progress' | 'pending') => void | Promise<void>;
}

export const ReopenSessionDialog: React.FC<ReopenSessionDialogProps> = ({
  open,
  sessionTitle,
  sessionDate,
  loading = false,
  onCancel,
  onConfirm,
}) => {
  const [destination, setDestination] = useState<'in_progress' | 'pending'>('in_progress');

  useEffect(() => {
    if (!open) return;
    setDestination('in_progress');
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !loading) onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, loading, onCancel]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reopen-dialog-title"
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
            <RotateCcw className="h-5 w-5 text-[#C4F82A] shrink-0" />
            <h2 id="reopen-dialog-title" className="text-base font-semibold text-[#F4F5F7]">
              Reopen Completed Session?
            </h2>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={onCancel}
            aria-label="Close dialog"
            className="p-1.5 rounded-lg text-[#9CA3AF] hover:bg-[#1C1F25] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 text-sm">
          <p className="rounded-lg border border-[#262A32] bg-[#0D0E10] px-3 py-2 text-xs font-semibold text-[#F4F5F7]">
            {sessionTitle} · <span className="text-[#9CA3AF] tabular-nums">{sessionDate}</span>
          </p>
          <p className="text-[#F4F5F7] leading-relaxed text-xs">
            This session is currently marked as completed. Reopening it will change its status, but your recorded weights, repetitions, sets, warm-ups, and notes will remain intact.
          </p>

          <div className="space-y-2 pt-1">
            <span className="text-xs font-medium text-[#9CA3AF]">Destination Status</span>
            <div className="grid grid-cols-1 gap-2">
              <button
                type="button"
                onClick={() => setDestination('in_progress')}
                className={`text-left rounded-lg border p-2.5 cursor-pointer transition-colors ${
                  destination === 'in_progress'
                    ? 'border-[#C4F82A] bg-[#C4F82A]/10'
                    : 'border-[#262A32] bg-[#0D0E10]'
                }`}
              >
                <p className="text-xs font-semibold text-[#F4F5F7]">In Progress (Recommended)</p>
                <p className="text-[11px] text-[#9CA3AF]">Resume logging or editing sets immediately.</p>
              </button>
              <button
                type="button"
                onClick={() => setDestination('pending')}
                className={`text-left rounded-lg border p-2.5 cursor-pointer transition-colors ${
                  destination === 'pending'
                    ? 'border-[#C4F82A] bg-[#C4F82A]/10'
                    : 'border-[#262A32] bg-[#0D0E10]'
                }`}
              >
                <p className="text-xs font-semibold text-[#F4F5F7]">Pending</p>
                <p className="text-[11px] text-[#9CA3AF]">Return session to scheduled pending state while keeping saved logs.</p>
              </button>
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-2 border-t border-[#262A32]">
          <Button type="button" variant="secondary" size="sm" disabled={loading} onClick={onCancel}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            disabled={loading}
            onClick={() => void onConfirm(destination)}
          >
            {loading ? 'Reopening…' : 'Reopen Session'}
          </Button>
        </div>
      </Card>
    </div>
  );
};
