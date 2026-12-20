import React, { useEffect, useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import { useCloudStore } from '../../services/cloudStore';
import {
  createProgrammeTemplate,
  duplicateProgrammeTemplate,
  updateProgrammeTemplate,
} from '../../services/programmeRepository';
import { WEEKDAY_NAMES } from '../../utils/calendarDate';
import { Badge, Button, Card } from '../ui/primitives';
import { ExercisePrescriptionEditor } from './ExercisePrescriptionEditor';
import type { ProgrammeTemplate, ProgrammeTemplateDay } from '../../types/workout';

interface TemplateEditorModalProps {
  open: boolean;
  editing: ProgrammeTemplate | null;
  onClose: () => void;
  onSaved?: (tpl: ProgrammeTemplate) => void;
}

function makeEmptyDay(dayOfWeek = 1): ProgrammeTemplateDay {
  return {
    dayOfWeek,
    dayName: WEEKDAY_NAMES[Math.max(0, Math.min(6, dayOfWeek - 1))],
    templateCode: 'CUSTOM',
    title: 'New Workout',
    focusLabel: '',
    category: 'Custom',
    isRecoveryDay: false,
    isPreMatch: false,
    exercises: [],
  };
}

export const TemplateEditorModal: React.FC<TemplateEditorModalProps> = ({
  open,
  editing,
  onClose,
  onSaved,
}) => {
  const { exerciseLibrary } = useCloudStore();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [days, setDays] = useState<ProgrammeTemplateDay[]>([]);
  const [activeDayIdx, setActiveDayIdx] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const isReadOnlyDefault = Boolean(editing?.isDefault);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setDirty(false);
    setActiveDayIdx(0);
    if (editing) {
      setName(editing.name);
      setDescription(editing.description);
      setDays(
        editing.days.map((d) => ({
          ...d,
          exercises: d.exercises.map((ex, i) => ({ ...ex, orderIndex: i + 1 })),
        }))
      );
    } else {
      setName('');
      setDescription('');
      setDays([makeEmptyDay(1)]);
    }
  }, [open, editing]);

  if (!open) return null;

  const currentDay = days[Math.min(activeDayIdx, Math.max(0, days.length - 1))];

  const updateDay = (idx: number, patch: Partial<ProgrammeTemplateDay>) => {
    setDirty(true);
    setDays((prev) =>
      prev.map((d, i) => {
        if (i !== idx) return d;
        const next: ProgrammeTemplateDay = { ...d, ...patch };
        if (patch.dayOfWeek !== undefined) {
          next.dayName = WEEKDAY_NAMES[Math.max(0, Math.min(6, patch.dayOfWeek - 1))];
        }
        return next;
      })
    );
  };

  const handleAddDay = () => {
    setDirty(true);
    const nextDayNum = ((days.length) % 7) + 1;
    setDays((prev) => [...prev, makeEmptyDay(nextDayNum)]);
    setActiveDayIdx(days.length);
  };

  const handleRemoveDay = (idx: number) => {
    if (days.length <= 1) return;
    setDirty(true);
    setDays((prev) => prev.filter((_, i) => i !== idx));
    setActiveDayIdx((cur) => Math.max(0, Math.min(cur, days.length - 2)));
  };

  const handleAttemptClose = () => {
    if (dirty && !isReadOnlyDefault) {
      const ok = window.confirm('Discard unsaved template changes?');
      if (!ok) return;
    }
    onClose();
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError('Template name is required.');
      return;
    }
    if (days.length === 0) {
      setError('Add at least one workout day.');
      return;
    }
    setSaving(true);
    try {
      const saved = editing
        ? await updateProgrammeTemplate(editing.id, { name, description, days })
        : await createProgrammeTemplate({ name, description, days });
      setDirty(false);
      onSaved?.(saved);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save template.');
    } finally {
      setSaving(false);
    }
  };

  const handleDuplicateDefault = async () => {
    if (!editing) return;
    setSaving(true);
    try {
      const copy = await duplicateProgrammeTemplate(editing.id, `${editing.name} (Custom)`);
      setDirty(false);
      onSaved?.(copy);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="template-editor-title"
    >
      <Card className="w-full max-w-3xl p-5 space-y-4 max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-[#262A32] pb-3">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="template-editor-title" className="text-base font-semibold text-[#F4F5F7]">
              {editing ? (isReadOnlyDefault ? 'Inspect Template' : 'Edit Template') : 'Create Workout Template'}
            </h2>
            {isReadOnlyDefault && <Badge variant="accent">Original Protected</Badge>}
          </div>
          <button
            type="button"
            onClick={handleAttemptClose}
            aria-label="Close"
            className="p-1.5 rounded-lg text-[#9CA3AF] hover:text-[#F4F5F7] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
          {error && (
            <div
              role="alert"
              className="rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 px-3 py-2 text-xs text-[#FCA5A5]"
            >
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#9CA3AF]">Template Name</label>
              <input
                type="text"
                required
                disabled={isReadOnlyDefault}
                value={name}
                onChange={(e) => {
                  setDirty(true);
                  setName(e.target.value);
                }}
                placeholder="e.g. Upper / Lower 4-Day"
                className="w-full rounded-lg border border-[#262A32] bg-[#0D0E10] px-3 py-2 text-sm text-[#F4F5F7] disabled:opacity-60"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#9CA3AF]">Description</label>
              <input
                type="text"
                disabled={isReadOnlyDefault}
                value={description}
                onChange={(e) => {
                  setDirty(true);
                  setDescription(e.target.value);
                }}
                placeholder="Reusable training structure"
                className="w-full rounded-lg border border-[#262A32] bg-[#0D0E10] px-3 py-2 text-sm text-[#F4F5F7] disabled:opacity-60"
              />
            </div>
          </div>

          {/* Template Day Tabs */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {days.map((d, idx) => (
                <button
                  key={`${d.dayOfWeek}-${idx}`}
                  type="button"
                  onClick={() => setActiveDayIdx(idx)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                    idx === activeDayIdx
                      ? 'bg-[#C4F82A] text-[#0D0E10] border-[#C4F82A]'
                      : 'bg-[#15171B] text-[#9CA3AF] border-[#262A32] hover:text-[#F4F5F7]'
                  }`}
                >
                  {d.dayName.slice(0, 3)} · {d.title} ({d.isRecoveryDay ? 'Rest' : d.exercises.length})
                </button>
              ))}
              {!isReadOnlyDefault && (
                <button
                  type="button"
                  onClick={handleAddDay}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-dashed border-[#C4F82A]/50 text-[#C4F82A] cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add Day</span>
                </button>
              )}
            </div>

            {currentDay && (
              <div className="rounded-xl border border-[#262A32] bg-[#121418] p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#C4F82A]">
                    Day {activeDayIdx + 1} Settings
                  </span>
                  {!isReadOnlyDefault && days.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveDay(activeDayIdx)}
                      className="inline-flex items-center gap-1 text-[11px] text-[#EF4444] hover:underline cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" />
                      Remove Day
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <label className="block">
                    <span className="text-[11px] text-[#9CA3AF]">Day of Week</span>
                    <select
                      disabled={isReadOnlyDefault}
                      value={currentDay.dayOfWeek}
                      onChange={(e) => updateDay(activeDayIdx, { dayOfWeek: Number(e.target.value) })}
                      className="mt-0.5 w-full rounded-md border border-[#262A32] bg-[#0D0E10] px-2.5 py-1.5 text-xs text-[#F4F5F7] disabled:opacity-60"
                    >
                      {WEEKDAY_NAMES.map((wn, i) => (
                        <option key={wn} value={i + 1}>
                          {wn}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block sm:col-span-2">
                    <span className="text-[11px] text-[#9CA3AF]">Workout Title</span>
                    <input
                      type="text"
                      disabled={isReadOnlyDefault}
                      value={currentDay.title}
                      onChange={(e) => updateDay(activeDayIdx, { title: e.target.value })}
                      className="mt-0.5 w-full rounded-md border border-[#262A32] bg-[#0D0E10] px-2.5 py-1.5 text-xs text-[#F4F5F7] disabled:opacity-60"
                    />
                  </label>
                </div>

                <div className="flex flex-wrap gap-4">
                  <label className="inline-flex items-center gap-2 text-xs text-[#F4F5F7]">
                    <input
                      type="checkbox"
                      disabled={isReadOnlyDefault}
                      checked={currentDay.isRecoveryDay}
                      onChange={(e) =>
                        updateDay(activeDayIdx, {
                          isRecoveryDay: e.target.checked,
                          templateCode: e.target.checked ? 'RECOVERY' : 'CUSTOM',
                          category: e.target.checked ? 'Recovery' : 'Custom',
                          exercises: e.target.checked ? [] : currentDay.exercises,
                        })
                      }
                    />
                    Rest / Recovery Day
                  </label>
                </div>

                {!currentDay.isRecoveryDay && (
                  isReadOnlyDefault ? (
                    <div className="space-y-1.5 pt-2 border-t border-[#262A32]">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
                        Exercises ({currentDay.exercises.length})
                      </p>
                      {currentDay.exercises.map((ex, i) => (
                        <div
                          key={`${ex.exerciseId}-${i}`}
                          className="rounded-md border border-[#262A32] bg-[#0D0E10] px-3 py-2 flex items-center justify-between gap-2 text-xs"
                        >
                          <span className="text-[#F4F5F7] font-medium">
                            #{i + 1} {ex.name}
                          </span>
                          <span className="text-[#9CA3AF] tabular-nums shrink-0">
                            {ex.targetSetsDisplay} × {ex.targetRepsDisplay} · {ex.restLabel}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="pt-2 border-t border-[#262A32]">
                      <ExercisePrescriptionEditor
                        exercises={currentDay.exercises}
                        library={exerciseLibrary}
                        onChange={(next) => updateDay(activeDayIdx, { exercises: next })}
                      />
                    </div>
                  )
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap justify-end gap-2 pt-3 border-t border-[#262A32]">
            <Button type="button" variant="secondary" onClick={handleAttemptClose}>
              {isReadOnlyDefault ? 'Close' : 'Cancel'}
            </Button>
            {isReadOnlyDefault ? (
              <Button type="button" disabled={saving} onClick={() => void handleDuplicateDefault()}>
                {saving ? 'Duplicating…' : 'Duplicate to Customize'}
              </Button>
            ) : (
              <Button type="submit" disabled={saving}>
                {saving ? 'Saving…' : editing ? 'Save Template' : 'Create Template'}
              </Button>
            )}
          </div>
        </form>
      </Card>
    </div>
  );
};
