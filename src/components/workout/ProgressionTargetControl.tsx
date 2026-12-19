import React, { useEffect, useState } from 'react';
import { calculateNextWeightTarget } from '../../services/workoutRepository';
import type { NextSessionProgression, ProgressionAction } from '../../types/workout';

interface ProgressionTargetControlProps {
  exerciseName: string;
  currentWorkingWeightKg: number | null;
  progression?: NextSessionProgression | null;
  legacyTarget?: string;
  compact?: boolean;
  onChange: (next: NextSessionProgression | null) => void;
}

const ACTION_OPTIONS: Array<{ value: '' | ProgressionAction; label: string }> = [
  { value: '', label: 'No target' },
  { value: 'keep_same_weight', label: 'Keep Same Weight' },
  { value: 'increase_weight', label: 'Increase Weight' },
  { value: 'decrease_weight', label: 'Decrease Weight' },
  { value: 'set_specific_weight', label: 'Set Specific Weight' },
  { value: 'increase_reps', label: 'Increase Repetitions' },
];

export const ProgressionTargetControl: React.FC<ProgressionTargetControlProps> = ({
  exerciseName,
  currentWorkingWeightKg,
  progression,
  legacyTarget = '',
  compact = false,
  onChange,
}) => {
  const action = progression?.action ?? '';
  const [valueDraft, setValueDraft] = useState<string>(
    progression?.value !== null && progression?.value !== undefined ? String(progression.value) : ''
  );
  const [repsDraft, setRepsDraft] = useState<string>(
    progression?.repsDelta !== null && progression?.repsDelta !== undefined
      ? String(progression.repsDelta)
      : '1'
  );
  const [noteDraft, setNoteDraft] = useState<string>(progression?.note ?? '');

  useEffect(() => {
    setValueDraft(
      progression?.value !== null && progression?.value !== undefined ? String(progression.value) : ''
    );
    setRepsDraft(
      progression?.repsDelta !== null && progression?.repsDelta !== undefined
        ? String(progression.repsDelta)
        : '1'
    );
    setNoteDraft(progression?.note ?? '');
  }, [progression?.action, progression?.value, progression?.repsDelta, progression?.note]);

  const handleActionChange = (nextAction: '' | ProgressionAction) => {
    if (!nextAction) {
      onChange(null);
      return;
    }
    const existingNote = noteDraft.trim() || undefined;
    if (nextAction === 'keep_same_weight') {
      onChange({ action: nextAction, value: null, repsDelta: null, note: existingNote });
      return;
    }
    if (nextAction === 'increase_weight' || nextAction === 'decrease_weight') {
      const parsed = Number(valueDraft);
      const val = Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
      setValueDraft(String(val));
      onChange({ action: nextAction, value: val, repsDelta: null, note: existingNote });
      return;
    }
    if (nextAction === 'set_specific_weight') {
      const parsed = Number(valueDraft);
      const fallback = currentWorkingWeightKg !== null ? currentWorkingWeightKg : 5;
      const val = valueDraft !== '' && Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
      setValueDraft(String(val));
      onChange({ action: nextAction, value: val, repsDelta: null, note: existingNote });
      return;
    }
    if (nextAction === 'increase_reps') {
      const parsed = Number(repsDraft);
      const reps = Number.isInteger(parsed) && parsed >= 1 ? parsed : 1;
      setRepsDraft(String(reps));
      onChange({ action: nextAction, value: null, repsDelta: reps, note: existingNote });
    }
  };

  const commitNumericValue = (raw: string) => {
    if (action !== 'increase_weight' && action !== 'decrease_weight' && action !== 'set_specific_weight') {
      return;
    }
    const trimmed = raw.trim();
    if (trimmed === '') return;
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) return;
    if (action === 'set_specific_weight') {
      if (parsed < 0 || parsed > 1000) return;
    } else if (parsed <= 0 || parsed > 100) {
      return;
    }
    const rounded = Math.round(parsed * 100) / 100;
    setValueDraft(String(rounded));
    if (progression?.value !== rounded) {
      onChange({
        action,
        value: rounded,
        repsDelta: null,
        note: noteDraft.trim() || undefined,
      });
    }
  };

  const commitRepsDelta = (raw: string) => {
    if (action !== 'increase_reps') return;
    const parsed = Number(raw.trim());
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 20) return;
    setRepsDraft(String(parsed));
    if (progression?.repsDelta !== parsed) {
      onChange({
        action: 'increase_reps',
        value: null,
        repsDelta: parsed,
        note: noteDraft.trim() || undefined,
      });
    }
  };

  const commitNote = (raw: string) => {
    if (!action) return;
    const trimmed = raw.trim();
    if ((progression?.note ?? '') === trimmed) return;
    onChange({
      action,
      value: progression?.value ?? null,
      repsDelta: progression?.repsDelta ?? null,
      note: trimmed || undefined,
    });
  };

  const preview = progression
    ? calculateNextWeightTarget(currentWorkingWeightKg, progression)
    : null;

  const inputSize = compact ? 'h-8 px-2 text-xs' : 'h-10 px-3 text-sm';

  return (
    <div className={compact ? 'space-y-1.5' : 'space-y-2'}>
      <div className="flex flex-col sm:flex-row gap-1.5">
        <select
          aria-label={`${exerciseName} next session progression`}
          value={action}
          onChange={(e) => handleActionChange(e.target.value as '' | ProgressionAction)}
          className={`flex-1 min-w-0 rounded-md border border-[#262A32] bg-[#0D0E10] text-[#C4F82A] focus:border-[#C4F82A] focus:outline-none ${inputSize}`}
        >
          {ACTION_OPTIONS.map((opt) => (
            <option key={opt.value || 'none'} value={opt.value} className="text-[#F4F5F7] bg-[#15171B]">
              {opt.label}
            </option>
          ))}
        </select>

        {(action === 'increase_weight' ||
          action === 'decrease_weight' ||
          action === 'set_specific_weight') && (
          <div className="relative shrink-0 sm:w-28">
            <input
              type="number"
              step="0.5"
              min={action === 'set_specific_weight' ? '0' : '0.5'}
              max={action === 'set_specific_weight' ? '1000' : '100'}
              inputMode="decimal"
              aria-label={
                action === 'increase_weight'
                  ? `${exerciseName} increase amount kg`
                  : action === 'decrease_weight'
                    ? `${exerciseName} decrease amount kg`
                    : `${exerciseName} target weight kg`
              }
              value={valueDraft}
              onChange={(e) => setValueDraft(e.target.value)}
              onBlur={(e) => commitNumericValue(e.target.value)}
              placeholder={action === 'set_specific_weight' ? '7.5' : '1'}
              className={`w-full rounded-md border border-[#262A32] bg-[#0D0E10] pr-7 text-[#F4F5F7] font-mono tabular-nums focus:border-[#C4F82A] focus:outline-none ${inputSize}`}
            />
            <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[11px] text-[#9CA3AF]">
              kg
            </span>
          </div>
        )}

        {action === 'increase_reps' && (
          <div className="relative shrink-0 sm:w-28">
            <input
              type="number"
              step="1"
              min="1"
              max="20"
              inputMode="numeric"
              aria-label={`${exerciseName} extra reps per set`}
              value={repsDraft}
              onChange={(e) => setRepsDraft(e.target.value)}
              onBlur={(e) => commitRepsDelta(e.target.value)}
              placeholder="1"
              className={`w-full rounded-md border border-[#262A32] bg-[#0D0E10] pr-10 text-[#F4F5F7] font-mono tabular-nums focus:border-[#C4F82A] focus:outline-none ${inputSize}`}
            />
            <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[11px] text-[#9CA3AF]">
              reps
            </span>
          </div>
        )}
      </div>

      {action && (
        <input
          type="text"
          aria-label={`${exerciseName} progression note`}
          value={noteDraft}
          onChange={(e) => setNoteDraft(e.target.value)}
          onBlur={(e) => commitNote(e.target.value)}
          placeholder="Optional note (e.g. slow eccentric)"
          className={`w-full rounded-md border border-[#262A32] bg-[#0D0E10] text-[#9CA3AF] focus:border-[#C4F82A] focus:text-[#F4F5F7] focus:outline-none ${compact ? 'h-7 px-2 text-[11px]' : 'h-9 px-3 text-xs'}`}
        />
      )}

      {preview && (
        <p className="text-[11px] text-[#38BDF8] tabular-nums">
          Next session: <span className="font-semibold">{preview}</span>
        </p>
      )}

      {!progression && legacyTarget.trim() && (
        <p className="text-[11px] text-[#9CA3AF]">
          Legacy target: <span className="text-[#38BDF8]">{legacyTarget}</span>
        </p>
      )}
    </div>
  );
};
