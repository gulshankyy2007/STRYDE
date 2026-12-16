import React, { useEffect, useState } from 'react';
import { Pause, Play, RotateCcw, Timer } from 'lucide-react';

export function parseRestSeconds(restLabel: string): number {
  const match = restLabel.match(/(\d+)/);
  return match ? parseInt(match[1], 10) : 60;
}

interface RestTimerProps {
  defaultSeconds: number;
  exerciseName?: string;
}

export const RestTimer: React.FC<RestTimerProps> = ({ defaultSeconds, exerciseName }) => {
  const [duration, setDuration] = useState(defaultSeconds);
  const [remaining, setRemaining] = useState(defaultSeconds);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    setDuration(defaultSeconds);
    setRemaining(defaultSeconds);
    setRunning(false);
  }, [defaultSeconds, exerciseName]);

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      setRemaining((prev) => {
        if (prev <= 1) {
          setRunning(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [running]);

  const mins = Math.floor(remaining / 60);
  const secs = remaining % 60;
  const formatted = `${mins}:${String(secs).padStart(2, '0')}`;

  const adjust = (delta: number) => {
    setDuration((d) => Math.max(15, d + delta));
    setRemaining((r) => Math.max(0, r + delta));
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#262A32] bg-[#15171B] px-3 py-2">
      <div className="flex items-center gap-2 min-w-0">
        <div
          className={`h-7 w-7 rounded-lg flex items-center justify-center border shrink-0 ${
            remaining === 0
              ? 'bg-[#C4F82A]/20 border-[#C4F82A] text-[#C4F82A]'
              : running
              ? 'bg-[#38BDF8]/15 border-[#38BDF8]/40 text-[#38BDF8]'
              : 'bg-[#1C1F25] border-[#262A32] text-[#9CA3AF]'
          }`}
        >
          <Timer className="h-3.5 w-3.5" />
        </div>
        <div className="min-w-0">
          <p className="text-[10px] uppercase tracking-wider text-[#9CA3AF] truncate">
            Rest {exerciseName ? `· ${exerciseName}` : ''}
          </p>
          <p
            className={`font-mono text-sm sm:text-base font-bold tabular-nums leading-tight ${
              remaining === 0 ? 'text-[#C4F82A]' : 'text-[#F4F5F7]'
            }`}
          >
            {remaining === 0 ? '0:00 Ready' : formatted}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={() => adjust(-15)}
          aria-label="Subtract 15 seconds"
          className="rounded-md border border-[#262A32] bg-[#0D0E10] px-2 py-1 text-xs font-mono text-[#9CA3AF] hover:text-[#F4F5F7] cursor-pointer"
        >
          -15s
        </button>
        <button
          type="button"
          onClick={() => adjust(15)}
          aria-label="Add 15 seconds"
          className="rounded-md border border-[#262A32] bg-[#0D0E10] px-2 py-1 text-xs font-mono text-[#9CA3AF] hover:text-[#F4F5F7] cursor-pointer"
        >
          +15s
        </button>
        <button
          type="button"
          onClick={() => {
            if (remaining === 0) setRemaining(duration);
            setRunning((r) => !r);
          }}
          aria-label={running ? 'Pause rest timer' : 'Start rest timer'}
          className="inline-flex items-center gap-1 rounded-md bg-[#C4F82A] px-2.5 py-1 text-xs font-semibold text-[#0D0E10] cursor-pointer"
        >
          {running ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5 fill-current" />}
          <span>{running ? 'Pause' : remaining < duration && remaining > 0 ? 'Resume' : 'Start'}</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setRunning(false);
            setRemaining(duration);
          }}
          aria-label="Reset rest timer"
          className="rounded-md border border-[#262A32] bg-[#0D0E10] p-1.5 text-[#9CA3AF] hover:text-[#F4F5F7] cursor-pointer"
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
};
