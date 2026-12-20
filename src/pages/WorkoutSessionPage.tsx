import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Calendar,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  History,
  Minus,
  MoreVertical,
  Plus,
  RotateCcw,
  ShieldAlert,
  SkipForward,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { cloudStore, useCloudStore } from '../services/cloudStore';
import { getWeekdayNameFromISO, isValidISODateString } from '../utils/calendarDate';
import {
  addDynamicSet,
  addExerciseToSession,
  completeSession,
  duplicateSessionExercise,
  evaluateDoubleProgression,
  getPreviousCompletedExerciseTarget,
  getPreviousExerciseComparison,
  type PreviousExerciseComparison,
  removeDynamicSet,
  removeExerciseFromSession,
  reopenSession,
  reorderSessionExercises,
  resolveTodayWeightTarget,
  startSessionFromSchedule,
  updateExerciseLog,
  updateSessionDate,
  updateSessionNote,
  updateSetDetails,
} from '../services/workoutRepository';
import { ActionMenu } from '../components/ui/ActionMenu';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { useUndoToast } from '../components/ui/UndoProvider';
import { ProgressionTargetControl } from '../components/workout/ProgressionTargetControl';
import { ReopenSessionDialog } from '../components/workout/ReopenSessionDialog';
import { Badge, Button, Card } from '../components/ui/primitives';
import type { ExerciseLog, SetRecord } from '../types/workout';

interface ControlledWeightInputProps {
  value: number | null | undefined;
  onCommit: (raw: string) => void;
  ariaLabel: string;
  placeholder?: string;
  className?: string;
}

const ControlledWeightInput: React.FC<ControlledWeightInputProps> = ({
  value,
  onCommit,
  ariaLabel,
  placeholder = '—',
  className = '',
}) => {
  const [draft, setDraft] = useState<string>(
    value === null || value === undefined ? '' : String(value)
  );

  useEffect(() => {
    setDraft(value === null || value === undefined ? '' : String(value));
  }, [value]);

  return (
    <input
      type="number"
      step="0.5"
      min="0"
      inputMode="decimal"
      aria-label={ariaLabel}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => onCommit(draft)}
      placeholder={placeholder}
      className={className}
    />
  );
};

export const WorkoutSessionPage: React.FC = () => {
  const { sessionId: paramSessionId } = useParams<{ sessionId: string }>();
  const navigate = useNavigate();
  const [mobileIdx, setMobileIdx] = useState(0);
  const [mobilePrevOpen, setMobilePrevOpen] = useState(false);
  const [optimisticWeights, setOptimisticWeights] = useState<Record<string, number | null | undefined>>({});
  const pendingWeightRef = useRef<Map<string, number | null>>(new Map());
  const weightQueueRef = useRef<Map<string, Promise<void>>>(new Map());
  const [dateEditing, setDateEditing] = useState(false);
  const [dateDraft, setDateDraft] = useState('');
  const [pendingDateConfirm, setPendingDateConfirm] = useState<string | null>(null);
  const [dateSaving, setDateSaving] = useState(false);
  const [expandedPrevLogId, setExpandedPrevLogId] = useState<string | null>(null);
  const [prevData, setPrevData] = useState<Record<string, PreviousExerciseComparison | null>>({});
  const [targetData, setTargetData] = useState<Record<string, PreviousExerciseComparison | null>>({});
  const [addExOpen, setAddExOpen] = useState(false);
  const [customExName, setCustomExName] = useState('');
  const [customExSets, setCustomExSets] = useState(3);
  const [customExReps, setCustomExReps] = useState('10-12');
  const [customExRest, setCustomExRest] = useState('60 sec');
  const [selectedLibId, setSelectedLibId] = useState('');
  const [confirmLoggerAction, setConfirmLoggerAction] = useState<
    | { type: 'remove_exercise'; log: ExerciseLog }
    | { type: 'duplicate_exercise'; log: ExerciseLog }
    | { type: 'remove_set'; setRecord: SetRecord; exerciseName: string }
    | null
  >(null);
  const [loggerActionLoading, setLoggerActionLoading] = useState(false);
  const [reopenOpen, setReopenOpen] = useState(false);
  const [reopenLoading, setReopenLoading] = useState(false);
  const [completing, setCompleting] = useState(false);
  const { showToast } = useUndoToast();

  const {
    workoutSessions,
    scheduledWorkouts,
    exerciseLibrary,
    exerciseLogs: allExerciseLogs,
    setRecords: allSetRecords,
    sessionNotes,
  } = useCloudStore();

  const allSessions = useMemo(
    () => [...workoutSessions].sort((a, b) => b.sessionDate.localeCompare(a.sessionDate)),
    [workoutSessions]
  );
  const nextPendingSchedule = useMemo(
    () =>
      scheduledWorkouts.find(
        (s) => !s.isRecoveryDay && (s.status === 'in_progress' || s.status === 'pending')
      ),
    [scheduledWorkouts]
  );
  const library = useMemo(
    () => exerciseLibrary.filter((e) => !e.isArchived),
    [exerciseLibrary]
  );

  const resolvedSessionId = useMemo(() => {
    if (paramSessionId) return paramSessionId;
    const active = allSessions.find((s) => s.status === 'in_progress');
    if (active) return active.id;
    return allSessions[0]?.id ?? null;
  }, [paramSessionId, allSessions]);

  const session = useMemo(
    () => (resolvedSessionId ? workoutSessions.find((s) => s.id === resolvedSessionId) : undefined),
    [resolvedSessionId, workoutSessions]
  );

  const logs = useMemo(
    () =>
      resolvedSessionId
        ? allExerciseLogs
            .filter((l) => l.sessionId === resolvedSessionId)
            .sort((a, b) => a.orderIndex - b.orderIndex)
        : ([] as ExerciseLog[]),
    [resolvedSessionId, allExerciseLogs]
  );

  const sets = useMemo(
    () =>
      resolvedSessionId
        ? allSetRecords.filter((s) => s.sessionId === resolvedSessionId)
        : ([] as SetRecord[]),
    [resolvedSessionId, allSetRecords]
  );

  const sessionNote = useMemo(
    () =>
      resolvedSessionId
        ? sessionNotes.find((n) => n.sessionId === resolvedSessionId)
        : undefined,
    [resolvedSessionId, sessionNotes]
  );

  useEffect(() => {
    setMobileIdx(0);
    setExpandedPrevLogId(null);
  }, [resolvedSessionId]);

  const setsByLogId = useMemo(() => {
    const map = new Map<string, SetRecord[]>();
    for (const s of sets ?? []) {
      const list = map.get(s.exerciseLogId) ?? [];
      list.push(s);
      map.set(s.exerciseLogId, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.setNumber - b.setNumber);
    }
    return map;
  }, [sets]);

  // Load previous comparison automatically when expanded or on mobile active exercise
  const loadPrevComparison = async (log: ExerciseLog) => {
    if (!session) return;
    if (prevData[log.id] !== undefined) return;
    const comp = await getPreviousExerciseComparison(
      log.exerciseName,
      session.sessionDate,
      session.id,
      log.exerciseId
    );
    setPrevData((prev) => ({ ...prev, [log.id]: comp }));
  };

  const activeMobileLog = logs?.[Math.min(mobileIdx, Math.max(0, (logs?.length ?? 1) - 1))];

  useEffect(() => {
    if (!session || !logs || logs.length === 0) return;
    let cancelled = false;
    const missingPrev = logs.filter((l) => prevData[l.id] === undefined);
    const missingTarget = logs.filter((l) => targetData[l.id] === undefined);
    if (missingPrev.length === 0 && missingTarget.length === 0) return;
    void (async () => {
      const prevUpdates: Record<string, PreviousExerciseComparison | null> = {};
      const targetUpdates: Record<string, PreviousExerciseComparison | null> = {};
      for (const l of missingPrev) {
        prevUpdates[l.id] = await getPreviousExerciseComparison(
          l.exerciseName,
          session.sessionDate,
          session.id,
          l.exerciseId
        );
      }
      for (const l of missingTarget) {
        targetUpdates[l.id] = await getPreviousCompletedExerciseTarget(
          l.exerciseName,
          session.sessionDate,
          session.id,
          l.exerciseId
        );
      }
      if (!cancelled) {
        if (Object.keys(prevUpdates).length > 0) {
          setPrevData((prev) => ({ ...prev, ...prevUpdates }));
        }
        if (Object.keys(targetUpdates).length > 0) {
          setTargetData((prev) => ({ ...prev, ...targetUpdates }));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [session?.id, session?.sessionDate, logs.map((l) => l.id).join(',')]);

  if (!session || !logs) {
    return (
      <Card className="p-6 text-center space-y-4">
        <p className="text-sm text-[#9CA3AF]">No workout session selected.</p>
        {nextPendingSchedule && (
          <Button
            onClick={async () => {
              const s = await startSessionFromSchedule(nextPendingSchedule.id);
              navigate(`/session/${s.id}`);
            }}
          >
            Start {nextPendingSchedule.title}
          </Button>
        )}
      </Card>
    );
  }

  const completedCount = logs.filter((l) => l.completed).length;

  const enqueueWorkingWeightSave = (logId: string, next: number | null) => {
    pendingWeightRef.current.set(logId, next);
    setOptimisticWeights((prev) => ({ ...prev, [logId]: next }));

    const prevTask = weightQueueRef.current.get(logId) ?? Promise.resolve();
    const task = prevTask
      .catch(() => undefined)
      .then(async () => {
        try {
          await updateExerciseLog(logId, { workingWeightKg: next });
          if (pendingWeightRef.current.get(logId) === next) {
            pendingWeightRef.current.delete(logId);
            setOptimisticWeights((prev) => {
              const copy = { ...prev };
              delete copy[logId];
              return copy;
            });
          }
        } catch (err) {
          if (pendingWeightRef.current.get(logId) === next) {
            pendingWeightRef.current.delete(logId);
            const confirmed =
              cloudStore.getSnapshot().exerciseLogs.find((l) => l.id === logId)?.workingWeightKg ?? null;
            setOptimisticWeights((prev) => ({ ...prev, [logId]: confirmed }));
          }
          showToast({
            tone: 'error',
            message: err instanceof Error ? err.message : 'Could not save weight. Restored previous value.',
          });
        }
      });
    weightQueueRef.current.set(logId, task);
  };

  const handleWeightChange = async (
    log: ExerciseLog,
    field: 'warmupWeightKg' | 'workingWeightKg',
    raw: string
  ) => {
    const trimmed = raw.trim();
    const val = trimmed === '' ? null : Number(trimmed);
    if (val !== null && (Number.isNaN(val) || val < 0 || val > 1000)) return;
    if (field === 'workingWeightKg') {
      const currentEffective = pendingWeightRef.current.has(log.id)
        ? pendingWeightRef.current.get(log.id)
        : log.workingWeightKg;
      if (val === currentEffective) return;
      enqueueWorkingWeightSave(log.id, val);
      return;
    }

    if (val === log[field]) return;
    try {
      await updateExerciseLog(log.id, { [field]: val });
    } catch (err) {
      showToast({
        tone: 'error',
        message: err instanceof Error ? err.message : 'Could not save warm-up weight.',
      });
    }
  };

  const handleStepWeight = (log: ExerciseLog, delta: number) => {
    const hasPending = pendingWeightRef.current.has(log.id);
    const current = hasPending
      ? (pendingWeightRef.current.get(log.id) ?? 0)
      : (optimisticWeights[log.id] ?? log.workingWeightKg ?? 0);
    const next = Math.max(0, Math.round((current + delta) * 100) / 100);
    enqueueWorkingWeightSave(log.id, next);
  };

  const handleProgressionChange = async (
    log: ExerciseLog,
    nextProg: ExerciseLog['nextSessionProgression']
  ) => {
    try {
      await updateExerciseLog(log.id, { nextSessionProgression: nextProg });
    } catch (err) {
      showToast({
        tone: 'error',
        message:
          err instanceof Error && err.message
            ? `Could not save next session target: ${err.message}`
            : 'Could not save next session target. Please try again.',
      });
    }
  };

  const commitSessionDate = async (nextDate: string) => {
    setDateSaving(true);
    try {
      await updateSessionDate(session.id, nextDate);
      setDateEditing(false);
      setPendingDateConfirm(null);
      showToast({ message: `Workout date updated to ${nextDate}.` });
    } catch (err) {
      showToast({
        tone: 'error',
        message: err instanceof Error ? err.message : 'Could not update workout date.',
      });
    } finally {
      setDateSaving(false);
    }
  };

  const handleRequestDateChange = (nextDate: string) => {
    if (!isValidISODateString(nextDate)) {
      showToast({ tone: 'error', message: 'Please enter a valid date (YYYY-MM-DD).' });
      return;
    }
    if (nextDate === session.sessionDate) {
      setDateEditing(false);
      return;
    }
    if (session.status === 'completed') {
      setPendingDateConfirm(nextDate);
      return;
    }
    void commitSessionDate(nextDate);
  };

  const handleSetChange = async (setRecordId: string, rawValue: string) => {
    await updateSetDetails(setRecordId, { rawValue });
  };

  const handleAddSet = async (logId: string) => {
    await addDynamicSet(logId);
  };

  const executeLoggerConfirm = async () => {
    if (!confirmLoggerAction) return;
    setLoggerActionLoading(true);
    try {
      if (confirmLoggerAction.type === 'remove_exercise') {
        await removeExerciseFromSession(confirmLoggerAction.log.id);
      } else if (confirmLoggerAction.type === 'duplicate_exercise') {
        await duplicateSessionExercise(confirmLoggerAction.log.id);
      } else if (confirmLoggerAction.type === 'remove_set') {
        await removeDynamicSet(confirmLoggerAction.setRecord.id);
      }
    } finally {
      setLoggerActionLoading(false);
      setConfirmLoggerAction(null);
    }
  };

  const handleToggleSkipSet = async (sr: SetRecord) => {
    const prevStatus = sr.status ?? (sr.isCompleted ? 'completed' : 'incomplete');
    const nextStatus = prevStatus === 'skipped' ? 'incomplete' : 'skipped';
    await updateSetDetails(sr.id, { status: nextStatus });
    showToast({
      message: nextStatus === 'skipped' ? `Set ${sr.setNumber} marked skipped.` : `Set ${sr.setNumber} restored.`,
      onUndo: async () => {
        await updateSetDetails(sr.id, { status: prevStatus });
      },
    });
  };

  const handleAddExerciseSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const libItem = library?.find((x) => x.id === selectedLibId);
    const name = libItem ? libItem.name : customExName.trim();
    if (!name) return;

    await addExerciseToSession(session.id, {
      exerciseId: libItem?.id,
      name,
      category: libItem?.category ?? 'Custom',
      measurementType: libItem?.measurementType ?? 'weight_reps',
      targetSets: libItem ? libItem.defaultSets : customExSets,
      targetRepsDisplay: libItem ? libItem.defaultRepsDisplay : customExReps,
      restLabel: libItem ? libItem.defaultRestLabel : customExRest,
      description: libItem?.description,
    });
    setAddExOpen(false);
    setSelectedLibId('');
    setCustomExName('');
  };

  const handleMoveExercise = async (index: number, dir: -1 | 1) => {
    const targetIdx = index + dir;
    if (targetIdx < 0 || targetIdx >= logs.length) return;
    const prevIds = logs.map((l) => l.id);
    const ids = [...prevIds];
    const [moved] = ids.splice(index, 1);
    ids.splice(targetIdx, 0, moved);
    await reorderSessionExercises(session.id, ids);
    showToast({
      message: 'Exercise order updated.',
      onUndo: async () => {
        await reorderSessionExercises(session.id, prevIds);
      },
    });
  };

  const handleCompleteSession = async () => {
    if (completing) return;
    setCompleting(true);
    try {
      await completeSession(session.id);
      showToast({
        message: 'Session marked Completed.',
        onUndo: async () => {
          await reopenSession(session.id, 'in_progress');
        },
      });
    } catch (err) {
      showToast({
        tone: 'error',
        message: err instanceof Error ? err.message : 'Could not complete session',
      });
    } finally {
      setCompleting(false);
    }
  };

  const handleReopenConfirm = async (destination: 'in_progress' | 'pending') => {
    setReopenLoading(true);
    try {
      await reopenSession(session.id, destination);
      setReopenOpen(false);
      showToast({
        message: `Session reopened as ${destination === 'in_progress' ? 'In Progress' : 'Pending'}.`,
        onUndo: async () => {
          await completeSession(session.id);
        },
      });
    } catch (err) {
      showToast({
        tone: 'error',
        message: err instanceof Error ? err.message : 'Could not reopen session',
      });
    } finally {
      setReopenLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Session Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => navigate('/programme')}
              className="inline-flex items-center gap-1 text-xs text-[#9CA3AF] hover:text-[#F4F5F7] cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              My Workouts
            </button>
            <span className="text-xs text-[#262A32]">/</span>
            {dateEditing ? (
              <div className="inline-flex items-center gap-1.5">
                <input
                  type="date"
                  aria-label="Workout date"
                  value={dateDraft}
                  onChange={(e) => setDateDraft(e.target.value)}
                  className="rounded-md border border-[#262A32] bg-[#15171B] px-2 py-0.5 text-xs font-medium text-[#C4F82A] tabular-nums focus:border-[#C4F82A] focus:outline-none"
                />
                <button
                  type="button"
                  disabled={dateSaving}
                  onClick={() => handleRequestDateChange(dateDraft)}
                  className="rounded-md bg-[#C4F82A] px-2 py-0.5 text-[11px] font-semibold text-[#0D0E10] cursor-pointer disabled:opacity-50"
                >
                  Save
                </button>
                <button
                  type="button"
                  onClick={() => setDateEditing(false)}
                  className="rounded-md border border-[#262A32] px-2 py-0.5 text-[11px] text-[#9CA3AF] cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                aria-label="Change workout date"
                onClick={() => {
                  setDateDraft(session.sessionDate);
                  setDateEditing(true);
                }}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#C4F82A] tabular-nums hover:underline cursor-pointer"
              >
                <Calendar className="h-3 w-3" />
                <span>{session.sessionDate}</span>
              </button>
            )}
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-[#F4F5F7]">{session.title}</h1>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-[#9CA3AF]">
              {getWeekdayNameFromISO(session.sessionDate)}
            </span>
            {session.isPreMatch && (
              <Badge variant="warning">
                <ShieldAlert className="h-3 w-3" />
                Pre-Match Protocol
              </Badge>
            )}
            <Badge variant={session.status === 'completed' ? 'success' : 'accent'}>
              {completedCount} / {logs.length} Exercises Done
            </Badge>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => setAddExOpen(true)}>
            <Plus className="h-4 w-4" />
            <span>Add Exercise</span>
          </Button>
          {session.status !== 'completed' ? (
            <Button disabled={completing} onClick={() => void handleCompleteSession()}>
              <CheckCircle2 className="h-4 w-4" />
              <span>{completing ? 'Completing…' : 'Complete Session'}</span>
            </Button>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="success" className="px-3 py-1.5 text-xs">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Session Completed
              </Badge>
              <Button variant="secondary" size="sm" onClick={() => setReopenOpen(true)}>
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Reopen Session</span>
              </Button>
            </div>
          )}
        </div>
      </div>

      {/* Session Progress Bar */}
      <div className="space-y-1">
        <div className="h-1.5 w-full rounded-full bg-[#15171B] overflow-hidden border border-[#262A32]">
          <div
            className="h-full bg-[#C4F82A] transition-all duration-300"
            style={{ width: `${logs.length > 0 ? Math.round((completedCount / logs.length) * 100) : 0}%` }}
          />
        </div>
      </div>

      {/* DESKTOP: Zero-Horizontal-Scroll Spreadsheet-Inspired Table */}
      <div className="hidden md:block">
        <div
          tabIndex={0}
          role="region"
          aria-label="Workout session log table"
          className="rounded-xl border border-[#262A32] bg-[#15171B] overflow-hidden"
        >
          <table className="w-full table-fixed text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-[#262A32] bg-[#1C1F25] text-[#9CA3AF] uppercase tracking-wider text-[11px]">
                <th className="py-3 px-2.5 w-9">#</th>
                <th className="py-3 px-3 w-[23%]">Exercise & Target</th>
                <th className="py-3 px-2.5 w-[13%]">Weights (kg)</th>
                <th className="py-3 px-3 w-[34%]">Working Sets</th>
                <th className="py-3 px-2.5 w-[21%]">Notes & Next Target</th>
                <th className="py-3 px-2 text-center w-[9%]">Done</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#262A32]">
              {logs.map((log, rowIdx) => {
                const logSets = setsByLogId.get(log.id) ?? [];
                const prog = evaluateDoubleProgression(log, logSets);
                const prevOpen = expandedPrevLogId === log.id;
                const prev = prevData[log.id];

                return (
                  <React.Fragment key={log.id}>
                    <tr
                      className={`align-top transition-colors ${
                        log.completed ? 'bg-[#C4F82A]/[0.03]' : 'hover:bg-[#1C1F25]/50'
                      }`}
                    >
                      <td className="py-3 px-2.5 text-[#9CA3AF] tabular-nums font-medium">
                        {log.orderIndex}
                      </td>
                      <th className="py-3 px-3 font-normal text-left">
                        <div className="space-y-1.5">
                          <p className="font-semibold text-sm text-[#F4F5F7] leading-snug">
                            {log.exerciseName}
                          </p>
                          <p className="text-[11px] text-[#9CA3AF] tabular-nums">
                            Target: <strong className="text-[#F4F5F7]">{log.targetSetsDisplay} × {log.targetRepsDisplay}</strong>
                          </p>
                          {(() => {
                            const todayWeightTarget = resolveTodayWeightTarget(targetData[log.id]);
                            if (!todayWeightTarget) return null;
                            return (
                              <p className="text-[11px] text-[#9CA3AF] tabular-nums">
                                Today&apos;s Weight Target:{' '}
                                <strong className="text-[#38BDF8] font-semibold">{todayWeightTarget}</strong>
                              </p>
                            );
                          })()}
                          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                            <button
                              type="button"
                              aria-expanded={prevOpen}
                              aria-label={`Last Time performance for ${log.exerciseName}`}
                              onClick={() => {
                                if (prevOpen) {
                                  setExpandedPrevLogId(null);
                                } else {
                                  setExpandedPrevLogId(log.id);
                                  void loadPrevComparison(log);
                                }
                              }}
                              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors cursor-pointer ${
                                prevOpen
                                  ? 'border-[#C4F82A]/50 bg-[#C4F82A]/12 text-[#C4F82A]'
                                  : 'border-[#262A32] bg-[#0D0E10] text-[#9CA3AF] hover:text-[#F4F5F7]'
                              }`}
                            >
                              <History className="h-3 w-3" />
                              <span>Last Time</span>
                            </button>
                            {prog.readyToIncrease && (
                              <span
                                title={prog.suggestion ?? undefined}
                                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#C4F82A]"
                              >
                                <Sparkles className="h-3 w-3" />
                                +1–2 kg ready
                              </span>
                            )}
                          </div>
                        </div>
                      </th>

                      <td className="py-3 px-2.5">
                        <div className="space-y-1.5">
                          <label className="block">
                            <span className="text-[10px] uppercase tracking-wider text-[#9CA3AF]">Working</span>
                            <ControlledWeightInput
                              ariaLabel={`${log.exerciseName} working weight kg`}
                              value={
                                log.id in optimisticWeights
                                  ? optimisticWeights[log.id]
                                  : log.workingWeightKg
                              }
                              onCommit={(raw) => void handleWeightChange(log, 'workingWeightKg', raw)}
                              placeholder="—"
                              className="mt-0.5 w-full rounded-md border border-[#262A32] bg-[#0D0E10] px-2 py-1.5 text-center font-mono text-xs font-semibold text-[#C4F82A] tabular-nums focus:border-[#C4F82A] focus:outline-none"
                            />
                          </label>
                          <label className="block">
                            <span className="text-[10px] uppercase tracking-wider text-[#9CA3AF]">Warm-Up</span>
                            <ControlledWeightInput
                              ariaLabel={`${log.exerciseName} warm-up weight kg`}
                              value={log.warmupWeightKg}
                              onCommit={(raw) => void handleWeightChange(log, 'warmupWeightKg', raw)}
                              placeholder="—"
                              className="mt-0.5 w-full rounded-md border border-[#262A32] bg-[#0D0E10] px-2 py-1 text-center font-mono text-[11px] text-[#F4F5F7] tabular-nums focus:border-[#C4F82A] focus:outline-none"
                            />
                          </label>
                        </div>
                      </td>

                      <td className="py-3 px-3">
                        <div className="flex flex-wrap items-start gap-2">
                          {logSets.map((sr) => {
                            const setNum = sr.setNumber;
                            const isFlagged = Boolean(sr.needsReview);
                            const isSkipped = sr.status === 'skipped';
                            const isAdditional = sr.setType === 'additional' || setNum > log.targetSets;

                            return (
                              <div
                                key={sr.id}
                                className="flex flex-col items-center gap-0.5 rounded-lg border border-[#262A32] bg-[#0D0E10] p-1.5"
                              >
                                <span className="text-[10px] font-medium text-[#9CA3AF]">
                                  S{setNum}{isAdditional ? '+' : ''}
                                </span>
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  title={
                                    isFlagged
                                      ? sr.reviewReason
                                      : isSkipped
                                      ? 'Skipped set'
                                      : isAdditional
                                      ? 'Additional working set'
                                      : undefined
                                  }
                                  aria-label={`${log.exerciseName} set ${setNum} reps${isFlagged ? ' (needs review)' : ''}`}
                                  defaultValue={sr.rawValue}
                                  onBlur={(e) => {
                                    if (e.target.value !== sr.rawValue) {
                                      void handleSetChange(sr.id, e.target.value);
                                    }
                                  }}
                                  placeholder="—"
                                  className={`w-14 rounded border bg-[#15171B] px-1 py-1 text-center font-mono text-xs tabular-nums focus:outline-none ${
                                    isFlagged
                                      ? 'border-[#F59E0B] text-[#F59E0B]'
                                      : isSkipped
                                      ? 'border-[#EF4444]/40 text-[#9CA3AF] line-through opacity-60'
                                      : isAdditional
                                      ? 'border-[#38BDF8]/50 text-[#38BDF8]'
                                      : 'border-[#262A32] text-[#F4F5F7] focus:border-[#C4F82A]'
                                  }`}
                                />
                                <div className="flex items-center gap-1.5 text-[10px]">
                                  {isFlagged && (
                                    <span className="font-semibold text-[#F59E0B]">Rev</span>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => void handleToggleSkipSet(sr)}
                                    title={isSkipped ? 'Restore set' : 'Skip set'}
                                    className="text-[#9CA3AF] hover:text-[#F59E0B] cursor-pointer"
                                  >
                                    {isSkipped ? 'Undo' : 'Skip'}
                                  </button>
                                  {logSets.length > 1 && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setConfirmLoggerAction({
                                          type: 'remove_set',
                                          setRecord: sr,
                                          exerciseName: log.exerciseName,
                                        })
                                      }
                                      title="Remove set"
                                      aria-label={`Remove set ${setNum}`}
                                      className="text-[#9CA3AF] hover:text-[#EF4444] cursor-pointer"
                                    >
                                      ×
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}

                          <button
                            type="button"
                            onClick={() => void handleAddSet(log.id)}
                            aria-label={`Add set to ${log.exerciseName}`}
                            className="inline-flex h-10 items-center gap-1 rounded-lg border border-dashed border-[#C4F82A]/40 bg-[#C4F82A]/5 px-2.5 text-[11px] font-semibold text-[#C4F82A] hover:bg-[#C4F82A]/15 cursor-pointer self-center"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            <span>Set</span>
                          </button>
                        </div>
                      </td>

                      <td className="py-3 px-2.5">
                        <div className="space-y-1.5">
                          <input
                            type="text"
                            aria-label={`${log.exerciseName} notes`}
                            defaultValue={log.notes}
                            onBlur={(e) => {
                              if (e.target.value !== log.notes) {
                                void updateExerciseLog(log.id, { notes: e.target.value });
                              }
                            }}
                            placeholder="Session note…"
                            className="w-full rounded-md border border-[#262A32] bg-[#0D0E10] px-2 py-1.5 text-xs text-[#F4F5F7] focus:border-[#C4F82A] focus:outline-none"
                          />
                          <ProgressionTargetControl
                            compact
                            exerciseName={log.exerciseName}
                            currentWorkingWeightKg={
                              log.id in optimisticWeights
                                ? (optimisticWeights[log.id] ?? null)
                                : log.workingWeightKg
                            }
                            progression={log.nextSessionProgression}
                            legacyTarget={log.nextSessionTarget}
                            onChange={(nextProg) => void handleProgressionChange(log, nextProg)}
                          />
                        </div>
                      </td>

                      <td className="py-3 px-2">
                        <div className="flex flex-col items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              void updateExerciseLog(log.id, { completed: !log.completed })
                            }
                            aria-label={`Mark ${log.exerciseName} ${log.completed ? 'incomplete' : 'complete'}`}
                            className={`inline-flex h-8 w-8 items-center justify-center rounded-md border transition-colors cursor-pointer ${
                              log.completed
                                ? 'bg-[#C4F82A] border-[#C4F82A] text-[#0D0E10]'
                                : 'bg-[#0D0E10] border-[#262A32] text-[#9CA3AF] hover:border-[#C4F82A]/50'
                            }`}
                          >
                            <Check className="h-4 w-4" />
                          </button>

                          <ActionMenu
                            triggerLabel={`More actions for ${log.exerciseName}`}
                            triggerContent={<MoreVertical className="h-3.5 w-3.5" />}
                            items={[
                              {
                                id: 'up',
                                label: 'Move Up',
                                disabled: rowIdx === 0,
                                onSelect: () => void handleMoveExercise(rowIdx, -1),
                              },
                              {
                                id: 'down',
                                label: 'Move Down',
                                disabled: rowIdx === logs.length - 1,
                                onSelect: () => void handleMoveExercise(rowIdx, 1),
                              },
                              {
                                id: 'dup',
                                label: 'Duplicate Exercise…',
                                icon: Copy,
                                onSelect: () =>
                                  setConfirmLoggerAction({ type: 'duplicate_exercise', log }),
                              },
                              {
                                id: 'del',
                                label: 'Remove Exercise…',
                                icon: Trash2,
                                tone: 'danger',
                                onSelect: () =>
                                  setConfirmLoggerAction({ type: 'remove_exercise', log }),
                              },
                            ]}
                          />
                        </div>
                      </td>
                    </tr>

                    {prevOpen && (
                      <tr className="bg-[#0D0E10]">
                        <td colSpan={6} className="px-4 py-3 text-xs">
                          {prev ? (
                            <div className="space-y-2">
                              <div className="flex flex-wrap items-center gap-3">
                                <span className="font-semibold text-[#C4F82A]">
                                  Last Time · {prev.sessionDate}
                                </span>
                                <span className="text-[#F4F5F7] font-medium">{prev.sessionTitle}</span>
                                <Badge variant={prev.sessionStatus === 'completed' ? 'success' : 'accent'}>
                                  {prev.sessionStatus === 'completed' ? 'Completed' : 'In Progress'}
                                </Badge>
                                <span className="text-[#9CA3AF]">
                                  Working: <strong className="text-[#F4F5F7]">{prev.workingWeightKg ?? '—'} kg</strong>
                                  {prev.warmupWeightKg !== null && ` · Warm-up: ${prev.warmupWeightKg} kg`}
                                </span>
                                <span className="text-[#9CA3AF]">
                                  ({prev.completedSetsCount}/{prev.prescribedSetsCount} prescribed completed
                                  {prev.skippedSetsCount > 0 ? ` · ${prev.skippedSetsCount} skipped` : ''})
                                </span>
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {prev.setDetails.map((sd) => (
                                  <span
                                    key={sd.setNumber}
                                    className={`rounded border px-2 py-0.5 font-mono text-[11px] tabular-nums ${
                                      sd.status === 'completed'
                                        ? 'border-[#22C55E]/30 bg-[#22C55E]/10 text-[#F4F5F7]'
                                        : sd.status === 'skipped'
                                        ? 'border-[#EF4444]/30 bg-[#EF4444]/10 text-[#9CA3AF] line-through'
                                        : 'border-[#262A32] bg-[#15171B] text-[#9CA3AF]'
                                    }`}
                                  >
                                    S{sd.setNumber}: {sd.weightKg ? `${sd.weightKg}kg×` : ''}
                                    {sd.rawValue || '—'} ({sd.status})
                                  </span>
                                ))}
                              </div>
                              {(prev.notes || prev.nextSessionTarget) && (
                                <div className="flex flex-wrap gap-4 text-[#9CA3AF]">
                                  {prev.notes && <span>Notes: “{prev.notes}”</span>}
                                  {prev.nextSessionTarget && (
                                    <span className="text-[#38BDF8]">
                                      Previous Target: “{prev.nextSessionTarget}”
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-[#9CA3AF]">No previous record.</span>
                          )}
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* MOBILE: Focused Touch-First Exercise Card Logger with Dynamic Sets & Prev Comparison */}
      {activeMobileLog && (
        <div className="md:hidden space-y-4">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {logs.map((l, idx) => (
              <button
                key={l.id}
                type="button"
                onClick={() => setMobileIdx(idx)}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold border shrink-0 transition-colors cursor-pointer ${
                  idx === mobileIdx
                    ? 'bg-[#C4F82A] text-[#0D0E10] border-[#C4F82A]'
                    : l.completed
                    ? 'bg-[#22C55E]/15 text-[#22C55E] border-[#22C55E]/30'
                    : 'bg-[#15171B] text-[#9CA3AF] border-[#262A32]'
                }`}
              >
                <span className="tabular-nums">#{l.orderIndex}</span>
                <span className="max-w-[120px] truncate">{l.exerciseName}</span>
                {l.completed && <Check className="h-3.5 w-3.5 shrink-0" />}
              </button>
            ))}
          </div>

          <Card className="p-4 space-y-5">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <Badge variant="accent">
                  Exercise {activeMobileLog.orderIndex} of {logs.length}
                </Badge>
              </div>
              <h2 className="text-lg font-bold text-[#F4F5F7]">{activeMobileLog.exerciseName}</h2>
              <p className="text-xs text-[#9CA3AF]">
                Prescribed Target:{' '}
                <span className="text-[#F4F5F7] font-semibold">
                  {activeMobileLog.targetSetsDisplay} × {activeMobileLog.targetRepsDisplay}
                </span>
              </p>
              {(() => {
                const todayWeightTarget = resolveTodayWeightTarget(targetData[activeMobileLog.id]);
                if (!todayWeightTarget) return null;
                return (
                  <p className="text-xs text-[#9CA3AF] tabular-nums">
                    Today&apos;s Weight Target:{' '}
                    <span className="text-[#38BDF8] font-semibold">{todayWeightTarget}</span>
                  </p>
                );
              })()}

              {/* Collapsible Last Time Context */}
              <div className="pt-1">
                <button
                  type="button"
                  aria-expanded={mobilePrevOpen}
                  aria-label={`Last Time performance for ${activeMobileLog.exerciseName}`}
                  onClick={() => {
                    setMobilePrevOpen((v) => !v);
                    void loadPrevComparison(activeMobileLog);
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#C4F82A] cursor-pointer"
                >
                  <History className="h-3.5 w-3.5" />
                  <span>
                    {prevData[activeMobileLog.id]
                      ? `Last Time (${prevData[activeMobileLog.id]!.sessionDate}): ${prevData[activeMobileLog.id]!.workingWeightKg ?? '—'} kg`
                      : 'Last Time: No previous record'}
                  </span>
                </button>
                {mobilePrevOpen && (
                  <div className="rounded-lg border border-[#262A32] bg-[#0D0E10] p-2.5 text-xs space-y-1.5 mt-2">
                    {prevData[activeMobileLog.id] ? (
                      <>
                        <div className="flex flex-wrap items-center justify-between gap-1 text-[#C4F82A] font-semibold">
                          <span>
                            {prevData[activeMobileLog.id]!.sessionDate} · {prevData[activeMobileLog.id]!.sessionTitle}
                          </span>
                          <span>{prevData[activeMobileLog.id]!.workingWeightKg ?? '—'} kg</span>
                        </div>
                        <p className="text-[#9CA3AF] font-mono">
                          {prevData[activeMobileLog.id]!.setRepsSummary.join(' · ') || '0 completed sets'}
                        </p>
                        {prevData[activeMobileLog.id]!.notes && (
                          <p className="text-[#9CA3AF]">Note: {prevData[activeMobileLog.id]!.notes}</p>
                        )}
                        {prevData[activeMobileLog.id]!.nextSessionTarget && (
                          <p className="text-[#38BDF8]">
                            Previous Target: {prevData[activeMobileLog.id]!.nextSessionTarget}
                          </p>
                        )}
                      </>
                    ) : (
                      <p className="text-[#9CA3AF]">No previous record.</p>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Working Weight Stepper */}
            <div className="grid grid-cols-1 gap-3">
              <div className="rounded-xl border border-[#262A32] bg-[#0D0E10] p-3 space-y-2">
                <span className="text-xs font-medium text-[#9CA3AF]">Working Weight (kg)</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-label="Decrease working weight by 2.5 kg"
                    onClick={() => handleStepWeight(activeMobileLog, -2.5)}
                    className="h-11 w-11 rounded-lg border border-[#262A32] bg-[#15171B] flex items-center justify-center text-[#F4F5F7] cursor-pointer active:scale-95"
                  >
                    <Minus className="h-4 w-4" />
                  </button>
                  <ControlledWeightInput
                    ariaLabel="Working weight kg"
                    value={
                      activeMobileLog.id in optimisticWeights
                        ? optimisticWeights[activeMobileLog.id]
                        : activeMobileLog.workingWeightKg
                    }
                    onCommit={(raw) => void handleWeightChange(activeMobileLog, 'workingWeightKg', raw)}
                    placeholder="0"
                    className="flex-1 min-w-0 h-11 rounded-lg border border-[#262A32] bg-[#15171B] text-center font-mono text-lg font-bold text-[#C4F82A] tabular-nums focus:border-[#C4F82A] focus:outline-none"
                  />
                  <button
                    type="button"
                    aria-label="Increase working weight by 2.5 kg"
                    onClick={() => handleStepWeight(activeMobileLog, 2.5)}
                    className="h-11 w-11 rounded-lg border border-[#262A32] bg-[#15171B] flex items-center justify-center text-[#F4F5F7] cursor-pointer active:scale-95"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>

            {/* Dynamic Working Sets */}
            <div className="space-y-2.5 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                <span className="text-xs font-medium text-[#9CA3AF] min-w-0">
                  Working Sets ({(setsByLogId.get(activeMobileLog.id) ?? []).length} total · {activeMobileLog.targetSets} prescribed)
                </span>
                <button
                  type="button"
                  onClick={() => void handleAddSet(activeMobileLog.id)}
                  className="inline-flex items-center gap-1 rounded-md border border-[#C4F82A]/40 bg-[#C4F82A]/10 px-2.5 py-1.5 text-xs font-semibold text-[#C4F82A] shrink-0 whitespace-nowrap cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5 shrink-0" />
                  <span>Add Set</span>
                </button>
              </div>

              <div className="space-y-2">
                {(setsByLogId.get(activeMobileLog.id) ?? []).map((sr) => {
                  const isExtra = sr.setType === 'additional' || sr.setNumber > activeMobileLog.targetSets;
                  const isSkipped = sr.status === 'skipped';
                  return (
                    <div
                      key={sr.id}
                      className={`rounded-xl border bg-[#0D0E10] p-2.5 flex items-center justify-between gap-2 ${
                        sr.needsReview
                          ? 'border-[#F59E0B]'
                          : isSkipped
                          ? 'border-[#EF4444]/40 opacity-65'
                          : isExtra
                          ? 'border-[#38BDF8]/40'
                          : 'border-[#262A32]'
                      }`}
                    >
                      <div className="flex flex-col min-w-0">
                        <span className="text-xs font-semibold text-[#F4F5F7]">
                          Set {sr.setNumber} {isExtra ? '(Extra)' : ''}
                        </span>
                        {sr.needsReview && (
                          <span className="text-[10px] font-semibold text-[#F59E0B]">Review M/D</span>
                        )}
                        {isSkipped && <span className="text-[10px] text-[#EF4444]">Skipped</span>}
                      </div>

                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          inputMode="decimal"
                          title={sr.needsReview ? sr.reviewReason : undefined}
                          aria-label={`Set ${sr.setNumber} reps`}
                          defaultValue={sr.rawValue}
                          onBlur={(e) => {
                            if (e.target.value !== sr.rawValue) {
                              void handleSetChange(sr.id, e.target.value);
                            }
                          }}
                          placeholder="Reps"
                          className="w-16 sm:w-20 h-11 rounded-lg border border-[#262A32] bg-[#15171B] text-center font-mono text-base font-semibold text-[#F4F5F7] tabular-nums"
                        />
                        <button
                          type="button"
                          onClick={() => void handleToggleSkipSet(sr)}
                          aria-label={`Skip set ${sr.setNumber}`}
                          className="h-11 w-10 rounded-lg border border-[#262A32] bg-[#15171B] flex items-center justify-center text-[#9CA3AF] shrink-0"
                        >
                          <SkipForward className="h-4 w-4" />
                        </button>
                        {(setsByLogId.get(activeMobileLog.id) ?? []).length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmLoggerAction({
                                type: 'remove_set',
                                setRecord: sr,
                                exerciseName: activeMobileLog.exerciseName,
                              })
                            }
                            aria-label={`Remove set ${sr.setNumber}`}
                            className="h-11 w-10 rounded-lg border border-[#262A32] bg-[#15171B] flex items-center justify-center text-[#EF4444] shrink-0"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Notes & Next Session Target */}
            <div className="grid grid-cols-1 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-[#9CA3AF]">Exercise Notes</label>
                <input
                  key={`mob-note-${activeMobileLog.id}`}
                  type="text"
                  defaultValue={activeMobileLog.notes}
                  onBlur={(e) =>
                    void updateExerciseLog(activeMobileLog.id, { notes: e.target.value })
                  }
                  placeholder="Form, RIR, feel…"
                  className="w-full h-11 rounded-lg border border-[#262A32] bg-[#0D0E10] px-3 text-sm text-[#F4F5F7]"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[#C4F82A]">Next Session Target</label>
                <ProgressionTargetControl
                  exerciseName={activeMobileLog.exerciseName}
                  currentWorkingWeightKg={
                    activeMobileLog.id in optimisticWeights
                      ? (optimisticWeights[activeMobileLog.id] ?? null)
                      : activeMobileLog.workingWeightKg
                  }
                  progression={activeMobileLog.nextSessionProgression}
                  legacyTarget={activeMobileLog.nextSessionTarget}
                  onChange={(nextProg) =>
                    void handleProgressionChange(activeMobileLog, nextProg)
                  }
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#262A32]">
              <Button
                variant="secondary"
                size="md"
                disabled={mobileIdx === 0}
                onClick={() => setMobileIdx((i) => Math.max(0, i - 1))}
              >
                <ChevronLeft className="h-4 w-4" />
                Prev
              </Button>
              <Button
                variant={activeMobileLog.completed ? 'secondary' : 'primary'}
                size="md"
                onClick={() =>
                  void updateExerciseLog(activeMobileLog.id, { completed: !activeMobileLog.completed })
                }
              >
                <Check className="h-4 w-4" />
                {activeMobileLog.completed ? 'Completed' : 'Done'}
              </Button>
              <Button
                variant="secondary"
                size="md"
                disabled={mobileIdx >= logs.length - 1}
                onClick={() => setMobileIdx((i) => Math.min(logs.length - 1, i + 1))}
              >
                Next
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </Card>
        </div>
      )}

      {/* Session-Level Notes */}
      <Card className="p-4 space-y-2">
        <label htmlFor="session-general-note" className="text-xs font-semibold uppercase tracking-wider text-[#9CA3AF]">
          Session Notes
        </label>
        <textarea
          id="session-general-note"
          rows={2}
          key={`sn-${session.id}`}
          defaultValue={sessionNote?.generalNote ?? ''}
          onBlur={(e) => {
            void updateSessionNote(session.id, e.target.value);
          }}
          placeholder="How did energy, form, RIR, and recovery feel today?"
          className="w-full rounded-lg border border-[#262A32] bg-[#0D0E10] p-3 text-sm text-[#F4F5F7] focus:border-[#C4F82A] focus:outline-none"
        />
      </Card>

      {/* Confirmation Dialog for Exercise / Set Delete & Duplicate */}
      {confirmLoggerAction && (
        <ConfirmDialog
          open={Boolean(confirmLoggerAction)}
          variant={confirmLoggerAction.type === 'duplicate_exercise' ? 'primary' : 'danger'}
          title={
            confirmLoggerAction.type === 'remove_exercise'
              ? 'Remove Exercise from Session?'
              : confirmLoggerAction.type === 'duplicate_exercise'
              ? 'Duplicate Exercise in Session?'
              : 'Remove Working Set?'
          }
          targetName={
            confirmLoggerAction.type === 'remove_set'
              ? `${confirmLoggerAction.exerciseName} — Set ${confirmLoggerAction.setRecord.setNumber}`
              : confirmLoggerAction.log.exerciseName
          }
          description={
            confirmLoggerAction.type === 'remove_exercise'
              ? 'This removes the exercise and its sets from this workout session only.'
              : confirmLoggerAction.type === 'duplicate_exercise'
              ? 'This adds an independent copy of this exercise to the current session.'
              : `You are about to remove Set ${confirmLoggerAction.setRecord.setNumber} from this session.`
          }
          consequence="Future workout templates and other historical sessions will NOT be affected."
          confirmLabel={
            confirmLoggerAction.type === 'duplicate_exercise' ? 'Confirm Copy' : 'Confirm Delete'
          }
          loading={loggerActionLoading}
          onCancel={() => setConfirmLoggerAction(null)}
          onConfirm={executeLoggerConfirm}
        />
      )}

      {/* Reopen Completed Session Dialog */}
      <ReopenSessionDialog
        open={reopenOpen}
        sessionTitle={session.title}
        sessionDate={session.sessionDate}
        loading={reopenLoading}
        onCancel={() => setReopenOpen(false)}
        onConfirm={handleReopenConfirm}
      />

      {/* Completed Session Date Change Confirmation */}
      {pendingDateConfirm && (
        <ConfirmDialog
          open={Boolean(pendingDateConfirm)}
          variant="primary"
          title="Change Completed Workout Date?"
          targetName={`${session.title} (${session.sessionDate} → ${pendingDateConfirm})`}
          description="This workout is already marked completed. Changing its date will move this session in your workout history without duplicating or deleting any sets."
          consequence="All recorded weights, repetitions, and notes will remain intact."
          confirmLabel="Update Date"
          loading={dateSaving}
          onCancel={() => setPendingDateConfirm(null)}
          onConfirm={() => commitSessionDate(pendingDateConfirm)}
        />
      )}

      {/* Add Exercise Modal */}
      {addExOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-ex-title"
        >
          <Card className="w-full max-w-md p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-[#262A32] pb-3">
              <h2 id="add-ex-title" className="text-base font-semibold text-[#F4F5F7]">
                Add Exercise to Session
              </h2>
              <button type="button" onClick={() => setAddExOpen(false)} aria-label="Close" className="p-1.5 rounded-lg text-[#9CA3AF]">
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleAddExerciseSubmit(e)} className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-[#9CA3AF]">Pick from Exercise Library</label>
                <select
                  value={selectedLibId}
                  onChange={(e) => setSelectedLibId(e.target.value)}
                  className="w-full rounded-lg border border-[#262A32] bg-[#0D0E10] px-3 py-2 text-sm text-[#F4F5F7]"
                >
                  <option value="">— Or create custom exercise below —</option>
                  {library?.map((ex) => (
                    <option key={ex.id} value={ex.id}>
                      {ex.name} ({ex.category} · {ex.defaultSets}×{ex.defaultRepsDisplay})
                    </option>
                  ))}
                </select>
              </div>

              {!selectedLibId && (
                <>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-[#9CA3AF]">Custom Exercise Name</label>
                    <input
                      type="text"
                      required={!selectedLibId}
                      value={customExName}
                      onChange={(e) => setCustomExName(e.target.value)}
                      placeholder="e.g. Cable Hammer Curl"
                      className="w-full rounded-lg border border-[#262A32] bg-[#0D0E10] px-3 py-2 text-sm text-[#F4F5F7]"
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <div className="space-y-1">
                      <label className="text-xs font-medium text-[#9CA3AF]">Sets</label>
                      <input
                        type="number"
                        min={1}
                        max={12}
                        value={customExSets}
                        onChange={(e) => setCustomExSets(Number(e.target.value))}
                        className="w-full rounded-lg border border-[#262A32] bg-[#0D0E10] px-2.5 py-2 text-sm text-[#F4F5F7]"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-medium text-[#9CA3AF]">Reps</label>
                      <input
                        type="text"
                        value={customExReps}
                        onChange={(e) => setCustomExReps(e.target.value)}
                        className="w-full rounded-lg border border-[#262A32] bg-[#0D0E10] px-2.5 py-2 text-sm text-[#F4F5F7]"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-medium text-[#9CA3AF]">Rest</label>
                      <input
                        type="text"
                        value={customExRest}
                        onChange={(e) => setCustomExRest(e.target.value)}
                        className="w-full rounded-lg border border-[#262A32] bg-[#0D0E10] px-2.5 py-2 text-sm text-[#F4F5F7]"
                      />
                    </div>
                  </div>
                </>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="secondary" onClick={() => setAddExOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit">Add to Session</Button>
              </div>
            </form>
          </Card>
        </div>
      )}
    </div>
  );
};
