import React from 'react';
import { AlertTriangle, Check, Cloud, Loader2, RefreshCw, WifiOff } from 'lucide-react';
import { cloudStore, useCloudStore } from '../../services/cloudStore';

export const CloudStatusBadge: React.FC = () => {
  const { online, saveState, lastError, conflict } = useCloudStore();

  if (!online) {
    return (
      <div
        role="status"
        className="inline-flex items-center gap-1.5 rounded-full border border-[#EF4444]/40 bg-[#EF4444]/10 px-2.5 py-1 text-xs font-medium text-[#EF4444]"
      >
        <WifiOff className="h-3.5 w-3.5 shrink-0" />
        <span>Offline</span>
      </div>
    );
  }

  if (saveState === 'conflict' && conflict) {
    return (
      <button
        type="button"
        onClick={() => void cloudStore.refreshFromCloud()}
        title={conflict.message}
        className="inline-flex items-center gap-1.5 rounded-full border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-2.5 py-1 text-xs font-medium text-[#F59E0B] hover:bg-[#F59E0B]/20 cursor-pointer"
      >
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
        <span>Conflict · Refresh</span>
      </button>
    );
  }

  if (saveState === 'error') {
    return (
      <button
        type="button"
        onClick={() => void cloudStore.retryLastMutation()}
        title={lastError ?? 'Save failed. Click to retry.'}
        className="inline-flex items-center gap-1.5 rounded-full border border-[#EF4444]/40 bg-[#EF4444]/10 px-2.5 py-1 text-xs font-medium text-[#EF4444] hover:bg-[#EF4444]/20 cursor-pointer"
      >
        <RefreshCw className="h-3.5 w-3.5 shrink-0" />
        <span>Save Failed · Retry</span>
      </button>
    );
  }

  if (saveState === 'saving') {
    return (
      <div
        role="status"
        className="inline-flex items-center gap-1.5 rounded-full border border-[#C4F82A]/40 bg-[#C4F82A]/10 px-2.5 py-1 text-xs font-medium text-[#C4F82A]"
      >
        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
        <span>Saving…</span>
      </div>
    );
  }

  if (saveState === 'unsaved') {
    return (
      <div
        role="status"
        className="inline-flex items-center gap-1.5 rounded-full border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-2.5 py-1 text-xs font-medium text-[#F59E0B]"
      >
        <span className="h-2 w-2 rounded-full bg-[#F59E0B]" />
        <span>Unsaved</span>
      </div>
    );
  }

  if (saveState === 'saved') {
    return (
      <div
        role="status"
        className="inline-flex items-center gap-1.5 rounded-full border border-[#22C55E]/40 bg-[#22C55E]/10 px-2.5 py-1 text-xs font-medium text-[#22C55E]"
      >
        <Check className="h-3.5 w-3.5 shrink-0" />
        <span>Saved</span>
      </div>
    );
  }

  return (
    <div
      role="status"
      className="inline-flex items-center gap-1.5 rounded-full border border-[#262A32] bg-[#15171B] px-2.5 py-1 text-xs font-medium text-[#9CA3AF]"
    >
      <Cloud className="h-3.5 w-3.5 shrink-0 text-[#22C55E]" />
      <span>Connected</span>
    </div>
  );
};
