import React, { useEffect, useState } from 'react';
import { CheckCircle2, Copy, ShieldCheck, X } from 'lucide-react';
import {
  buildWeekCopyPreview,
  createBlankWeek,
  createScheduledSession,
  createWeekFromTemplate,
  duplicateWeek,
  resolveExercisesForSchedule,
  saveWeekAsTemplate,
  updateScheduledSession,
  type WeekCopyMode,
  type WeekCopyPreview,
} from '../../services/programmeRepository';
import { useCloudStore } from '../../services/cloudStore';
import { ExercisePrescriptionEditor } from './ExercisePrescriptionEditor';
import { Badge, Button, Card } from '../ui/primitives';
import { getWeekdayNameFromISO } from '../../utils/calendarDate';
import type {
  PrescribedExerciseSnapshot,
  ProgrammeTemplate,
  ScheduledWorkout,
} from '../../types/workout';

interface CopyWeekModalProps {
  open: boolean;
  sourceWeekNumber: number;
  sourceSessions: ScheduledWorkout[];
  defaultStartDate: string;
  onClose: () => void;
  onCreated: (newWeekNumber: number) => void;
}

export const CopyWeekModal: React.FC<CopyWeekModalProps> = ({
  open,
  sourceWeekNumber,
  sourceSessions,
  defaultStartDate,
  onClose,
  onCreated,
}) => {
  const [mode, setMode] = useState<WeekCopyMode>('structure_and_targets');
  const [destName, setDestName] = useState('');
  const [destDesc, setDestDesc] = useState('');
  const [startDate, setStartDate] = useState(defaultStartDate);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [preview, setPreview] = useState<WeekCopyPreview | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setStartDate(defaultStartDate);
    setDestName(`Week ${sourceWeekNumber + 1}`);
    setDestDesc(`Copied from Week ${sourceWeekNumber}`);
    setSelectedIds(sourceSessions.map((s) => s.id));
  }, [open, sourceWeekNumber, defaultStartDate, sourceSessions]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    buildWeekCopyPreview(sourceWeekNumber, {
      mode,
      destinationName: destName,
      destinationDescription: destDesc,
      startDate,
      selectedScheduledIds: selectedIds,
    }).then((p) => {
      if (active) setPreview(p);
    });
    return () => {
      active = false;
    };
  }, [open, sourceWeekNumber, mode, destName, destDesc, startDate, selectedIds]);

  if (!open) return null;

  const toggleId = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const { week } = await duplicateWeek(sourceWeekNumber, {
        mode,
        destinationName: destName,
        destinationDescription: destDesc,
        startDate,
        selectedScheduledIds: selectedIds,
      });
      onCreated(week.weekNumber);
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="copy-week-title"
    >
      <Card className="w-full max-w-2xl p-5 space-y-4 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-[#262A32] pb-3">
          <div className="flex items-center gap-2">
            <Copy className="h-4 w-4 text-[#C4F82A]" />
            <h2 id="copy-week-title" className="text-base font-semibold text-[#F4F5F7]">
              Copy Week {sourceWeekNumber}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 rounded-lg text-[#9CA3AF] hover:bg-[#1C1F25]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleConfirm(e)} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#9CA3AF]">Destination Week Name</label>
              <input
                type="text"
                required
                value={destName}
                onChange={(e) => setDestName(e.target.value)}
                className="w-full rounded-lg border border-[#262A32] bg-[#0D0E10] px-3 py-2 text-sm text-[#F4F5F7]"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#9CA3AF]">Start Date</label>
              <input
                type="date"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full rounded-lg border border-[#262A32] bg-[#0D0E10] px-3 py-2 text-sm text-[#F4F5F7] tabular-nums"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-[#9CA3AF]">Duplication Option</label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {(
                [
                  ['structure_only', '1. Structure only', 'Sessions & exercise order with default 3×10-12'],
                  ['structure_and_targets', '2. Structure & prescribed targets', 'Preserves sets, rep ranges & rest intervals'],
                  ['structure_and_weights', '3. Structure & previous weights', 'Includes prior working weights as starting suggestions'],
                  ['selected_sessions', '4. Selected sessions only', 'Choose specific days to copy'],
                ] as const
              ).map(([val, title, desc]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setMode(val)}
                  className={`text-left rounded-lg border p-2.5 transition-colors cursor-pointer ${
                    mode === val
                      ? 'border-[#C4F82A] bg-[#C4F82A]/10'
                      : 'border-[#262A32] bg-[#0D0E10] hover:border-[#3A404D]'
                  }`}
                >
                  <p className="text-xs font-semibold text-[#F4F5F7]">{title}</p>
                  <p className="text-[11px] text-[#9CA3AF] mt-0.5">{desc}</p>
                </button>
              ))}
            </div>
          </div>

          {mode === 'selected_sessions' && (
            <div className="space-y-1.5">
              <span className="text-xs font-medium text-[#9CA3AF]">Select Sessions to Copy</span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {sourceSessions.map((s) => (
                  <label
                    key={s.id}
                    className="flex items-center gap-2 rounded-lg border border-[#262A32] bg-[#0D0E10] px-3 py-2 text-xs cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(s.id)}
                      onChange={() => toggleId(s.id)}
                    />
                    <span className="font-semibold text-[#C4F82A]">{getWeekdayNameFromISO(s.scheduledDate)}</span>
                    <span className="text-[#F4F5F7] truncate">{s.title}</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          {/* Copy Preview */}
          {preview && (
            <div className="rounded-xl border border-[#262A32] bg-[#0D0E10] p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-[#C4F82A]">
                  Copy Preview: Week {preview.sourceWeekNumber} → Week {preview.destinationWeekNumber}
                </span>
                <Badge variant="info">{preview.sessionsIncluded.length} sessions · {preview.totalExercises} exercises</Badge>
              </div>
              <div className="text-xs text-[#9CA3AF] space-y-1">
                <p className="flex items-center gap-1.5 text-[#22C55E]">
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                  Historical repetitions & completed sets will NOT be copied. Copied week is independent.
                </p>
                <p>
                  Prescribed targets: <strong className="text-[#F4F5F7]">{preview.includesTargets ? 'Included' : 'Reset to default'}</strong> ·
                  Previous weight suggestions: <strong className="text-[#F4F5F7]">{preview.includesWeightSuggestions ? 'Included' : 'None'}</strong>
                </p>
              </div>
              <div className="max-h-32 overflow-y-auto divide-y divide-[#262A32] text-xs">
                {preview.sessionsIncluded.map((s, idx) => (
                  <div key={idx} className="py-1.5 flex items-center justify-between gap-2">
                    <span className="text-[#F4F5F7] truncate">
                      <strong className="text-[#9CA3AF]">{getWeekdayNameFromISO(s.scheduledDate)}:</strong> {s.title}
                    </span>
                    <span className="text-[#9CA3AF] tabular-nums shrink-0">
                      {s.scheduledDate} · {s.isRecoveryDay ? 'Recovery' : `${s.exerciseCount} ex`}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-[#262A32]">
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              <CheckCircle2 className="h-4 w-4" />
              <span>{submitting ? 'Copying…' : 'Confirm & Create Week'}</span>
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
};

interface CreateWeekModalProps {
  open: boolean;
  templates: ProgrammeTemplate[];
  defaultStartDate: string;
  onClose: () => void;
  onCreated: (newWeekNumber: number) => void;
}

export const CreateWeekModal: React.FC<CreateWeekModalProps> = ({
  open,
  templates,
  defaultStartDate,
  onClose,
  onCreated,
}) => {
  const [mode, setMode] = useState<'template' | 'blank'>('template');
  const [templateId, setTemplateId] = useState(templates[0]?.id ?? 'prog-tpl-original-6day');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [startDate, setStartDate] = useState(defaultStartDate);

  useEffect(() => {
    if (!open) return;
    setStartDate(defaultStartDate);
    setTemplateId(templates[0]?.id ?? 'prog-tpl-original-6day');
    setName('');
    setDescription('');
  }, [open, defaultStartDate, templates]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'blank') {
      const w = await createBlankWeek({ name, description, startDate });
      onCreated(w.weekNumber);
    } else {
      const { week } = await createWeekFromTemplate(templateId, { name, description, startDate });
      onCreated(week.weekNumber);
    }
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-week-title"
    >
      <Card className="w-full max-w-md p-5 space-y-4">
        <div className="flex items-center justify-between border-b border-[#262A32] pb-3">
          <h2 id="create-week-title" className="text-base font-semibold text-[#F4F5F7]">
            Create Training Week
          </h2>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1.5 rounded-lg text-[#9CA3AF]">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setMode('template')}
            className={`rounded-lg border py-2 text-xs font-semibold cursor-pointer ${
              mode === 'template' ? 'border-[#C4F82A] bg-[#C4F82A]/10 text-[#C4F82A]' : 'border-[#262A32] text-[#9CA3AF]'
            }`}
          >
            From Saved Template
          </button>
          <button
            type="button"
            onClick={() => setMode('blank')}
            className={`rounded-lg border py-2 text-xs font-semibold cursor-pointer ${
              mode === 'blank' ? 'border-[#C4F82A] bg-[#C4F82A]/10 text-[#C4F82A]' : 'border-[#262A32] text-[#9CA3AF]'
            }`}
          >
            Blank Week
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
          {mode === 'template' && (
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#9CA3AF]">Programme Template</label>
              <select
                value={templateId}
                onChange={(e) => setTemplateId(e.target.value)}
                className="w-full rounded-lg border border-[#262A32] bg-[#0D0E10] px-3 py-2 text-sm text-[#F4F5F7]"
              >
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="space-y-1">
            <label className="text-xs font-medium text-[#9CA3AF]">Week Name</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Week 4"
              className="w-full rounded-lg border border-[#262A32] bg-[#0D0E10] px-3 py-2 text-sm text-[#F4F5F7]"
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-[#9CA3AF]">Start Date</label>
            <input
              type="date"
              required
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full rounded-lg border border-[#262A32] bg-[#0D0E10] px-3 py-2 text-sm text-[#F4F5F7] tabular-nums"
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-[#9CA3AF]">Description</label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-lg border border-[#262A32] bg-[#0D0E10] px-3 py-2 text-sm text-[#F4F5F7]"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit">Create Week</Button>
          </div>
        </form>
      </Card>
    </div>
  );
};

interface SessionModalProps {
  open: boolean;
  weekNumber: number;
  editing: ScheduledWorkout | null;
  defaultDate: string;
  onClose: () => void;
}

export const SessionModal: React.FC<SessionModalProps> = ({
  open,
  weekNumber,
  editing,
  defaultDate,
  onClose,
}) => {
  const { exerciseLibrary } = useCloudStore();
  const [title, setTitle] = useState('');
  const [focusLabel, setFocusLabel] = useState('');
  const [category, setCategory] = useState('Custom');
  const [dayOfWeek, setDayOfWeek] = useState(1);
  const [scheduledDate, setScheduledDate] = useState(defaultDate);
  const [isRecoveryDay, setIsRecoveryDay] = useState(false);
  const [isPreMatch, setIsPreMatch] = useState(false);
  const [exercises, setExercises] = useState<PrescribedExerciseSnapshot[]>([]);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setValidationError(null);
    if (editing) {
      setTitle(editing.title);
      setFocusLabel(editing.focusLabel);
      setCategory(editing.category || 'Custom');
      setDayOfWeek(editing.dayOfWeek);
      setScheduledDate(editing.scheduledDate);
      setIsRecoveryDay(editing.isRecoveryDay);
      setIsPreMatch(editing.isPreMatch);
      setExercises(editing.isRecoveryDay ? [] : resolveExercisesForSchedule(editing));
    } else {
      setTitle('');
      setFocusLabel('');
      setCategory('Custom');
      setDayOfWeek(1);
      setScheduledDate(defaultDate);
      setIsRecoveryDay(false);
      setIsPreMatch(false);
      setExercises([]);
    }
  }, [open, editing, defaultDate]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);

    if (!isRecoveryDay && exercises.length === 0) {
      setValidationError('Add at least one exercise before saving this workout (or mark it as Rest / Recovery).');
      return;
    }

    const normalizedExercises = isRecoveryDay
      ? []
      : exercises.map((ex, i) => ({
          ...ex,
          orderIndex: i + 1,
          targetSets: Math.min(10, Math.max(1, Number(ex.targetSets) || 1)),
          targetSetsDisplay: String(Math.min(10, Math.max(1, Number(ex.targetSets) || 1))),
          targetRepsDisplay: ex.targetRepsDisplay.trim() || '8-12',
          restLabel: ex.restLabel.trim() || '90 sec',
        }));

    setSaving(true);
    try {
      if (editing) {
        await updateScheduledSession(editing.id, {
          title,
          focusLabel,
          category: isRecoveryDay ? 'Recovery' : category,
          dayOfWeek,
          scheduledDate,
          isRecoveryDay,
          isPreMatch,
          customExercises: normalizedExercises,
        });
      } else {
        await createScheduledSession(weekNumber, {
          dayOfWeek,
          scheduledDate,
          title: title || (isRecoveryDay ? 'Rest / Active Recovery' : 'Custom Workout'),
          focusLabel,
          category: isRecoveryDay ? 'Recovery' : category,
          isRecoveryDay,
          isPreMatch,
          customExercises: normalizedExercises,
        });
      }
      onClose();
    } catch (err) {
      setValidationError(err instanceof Error ? err.message : 'Failed to save workout session.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="session-modal-title"
    >
      <Card className="w-full max-w-2xl p-5 space-y-4 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-[#262A32] pb-3">
          <h2 id="session-modal-title" className="text-base font-semibold text-[#F4F5F7]">
            {editing ? 'Edit Workout Session' : `Add Workout to Week ${weekNumber}`}
          </h2>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1.5 rounded-lg text-[#9CA3AF]">
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          {validationError && (
            <div
              role="alert"
              className="rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 px-3 py-2 text-xs text-[#FCA5A5]"
            >
              {validationError}
            </div>
          )}

          <div className="space-y-1">
            <label className="text-xs font-medium text-[#9CA3AF]">Workout Name</label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Upper Power & Conditioning"
              className="w-full rounded-lg border border-[#262A32] bg-[#0D0E10] px-3 py-2 text-sm text-[#F4F5F7]"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#9CA3AF]">Date</label>
              <input
                type="date"
                required
                value={scheduledDate}
                onChange={(e) => setScheduledDate(e.target.value)}
                className="w-full rounded-lg border border-[#262A32] bg-[#0D0E10] px-3 py-2 text-sm text-[#F4F5F7] tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#9CA3AF]">Calendar Weekday</label>
              <div className="w-full rounded-lg border border-[#262A32] bg-[#121418] px-3 py-2 text-sm font-medium text-[#C4F82A]">
                {scheduledDate ? getWeekdayNameFromISO(scheduledDate) : '—'}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#9CA3AF]">Category</label>
              <input
                type="text"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full rounded-lg border border-[#262A32] bg-[#0D0E10] px-3 py-2 text-sm text-[#F4F5F7]"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#9CA3AF]">Focus / Description</label>
              <input
                type="text"
                value={focusLabel}
                onChange={(e) => setFocusLabel(e.target.value)}
                placeholder="e.g. Strength & hypertrophy"
                className="w-full rounded-lg border border-[#262A32] bg-[#0D0E10] px-3 py-2 text-sm text-[#F4F5F7]"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-4 pt-1">
            <label className="inline-flex items-center gap-2 text-xs text-[#F4F5F7] cursor-pointer">
              <input
                type="checkbox"
                checked={isRecoveryDay}
                onChange={(e) => setIsRecoveryDay(e.target.checked)}
              />
              Rest / Recovery Session
            </label>
            {!isRecoveryDay && (
              <label className="inline-flex items-center gap-2 text-xs text-[#F4F5F7] cursor-pointer">
                <input
                  type="checkbox"
                  checked={isPreMatch}
                  onChange={(e) => setIsPreMatch(e.target.checked)}
                />
                Pre-Match Protocol
              </label>
            )}
          </div>

          {!isRecoveryDay && (
            <div className="border-t border-[#262A32] pt-3">
              <ExercisePrescriptionEditor
                exercises={exercises}
                library={exerciseLibrary}
                onChange={setExercises}
              />
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-[#262A32]">
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Saving…' : editing ? 'Save Workout' : 'Add Workout'}
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
};

interface SaveTemplateModalProps {
  open: boolean;
  weekNumber: number;
  onClose: () => void;
}

export const SaveTemplateModal: React.FC<SaveTemplateModalProps> = ({
  open,
  weekNumber,
  onClose,
}) => {
  const [name, setName] = useState(`Week ${weekNumber} Template`);
  const [desc, setDesc] = useState('');

  useEffect(() => {
    if (open) {
      setName(`Week ${weekNumber} Template`);
      setDesc(`Saved from Week ${weekNumber}`);
    }
  }, [open, weekNumber]);

  if (!open) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    await saveWeekAsTemplate(weekNumber, { name, description: desc });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
    >
      <Card className="w-full max-w-md p-5 space-y-4">
        <div className="flex items-center justify-between border-b border-[#262A32] pb-3">
          <h2 className="text-base font-semibold text-[#F4F5F7]">Save Week {weekNumber} as Template</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1.5 rounded-lg text-[#9CA3AF]">
            <X className="h-4 w-4" />
          </button>
        </div>
        <form onSubmit={(e) => void handleSave(e)} className="space-y-3">
          <div className="space-y-1">
            <label className="text-xs font-medium text-[#9CA3AF]">Template Name</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-lg border border-[#262A32] bg-[#0D0E10] px-3 py-2 text-sm text-[#F4F5F7]"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-[#9CA3AF]">Description</label>
            <textarea
              rows={2}
              value={desc}
              onChange={(e) => setDesc(e.target.value)}
              className="w-full rounded-lg border border-[#262A32] bg-[#0D0E10] px-3 py-2 text-sm text-[#F4F5F7]"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit">Save Template</Button>
          </div>
        </form>
      </Card>
    </div>
  );
};
