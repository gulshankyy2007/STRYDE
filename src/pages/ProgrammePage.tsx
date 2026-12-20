import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  BookmarkPlus,
  BookOpen,
  CalendarPlus,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Edit3,
  MoreVertical,
  Play,
  Plus,
  RotateCcw,
  ShieldAlert,
  SkipForward,
  Trash2,
} from 'lucide-react';
import { useCloudStore } from '../services/cloudStore';
import {
  createWeekFromTemplate,
  deleteProgrammeTemplate,
  deleteScheduledSessionSafely,
  deleteWeekSafely,
  duplicateProgrammeTemplate,
  duplicateScheduledSession,
  resolveExercisesForSchedule,
  updateWeek,
} from '../services/programmeRepository';
import {
  reopenSession,
  startSessionFromSchedule,
  updateScheduledWorkoutStatus,
} from '../services/workoutRepository';
import { ActionMenu } from '../components/ui/ActionMenu';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { useUndoToast } from '../components/ui/UndoProvider';
import { Badge, Button, Card } from '../components/ui/primitives';
import { ReopenSessionDialog } from '../components/workout/ReopenSessionDialog';
import { TemplateEditorModal } from '../components/programme/TemplateEditorModal';
import {
  CopyWeekModal,
  CreateWeekModal,
  SaveTemplateModal,
  SessionModal,
} from '../components/programme/WeekModals';
import {
  addDaysISO,
  getWeekDateRange,
  getWeekdayNameFromISO,
  groupSessionsByCalendarWeek,
  resolveWeekPhaseAndTitle,
  sortScheduledChronologically,
} from '../utils/calendarDate';
import type { ProgrammeTemplate, ScheduledWorkout, WorkoutStatus } from '../types/workout';

const STATUS_BADGE: Record<
  WorkoutStatus,
  { label: string; variant: 'success' | 'accent' | 'warning' | 'danger' | 'info' | 'default' }
> = {
  completed: { label: 'Completed', variant: 'success' },
  in_progress: { label: 'In Progress', variant: 'accent' },
  pending: { label: 'Pending', variant: 'info' },
  skipped: { label: 'Skipped', variant: 'danger' },
  recovery: { label: 'Cricket / Recovery', variant: 'default' },
};

type PendingAction =
  | { type: 'delete_week' }
  | { type: 'archive_week'; nextStatus: 'archived' | 'active' }
  | { type: 'delete_session'; session: ScheduledWorkout }
  | { type: 'copy_session'; session: ScheduledWorkout }
  | { type: 'delete_template'; template: ProgrammeTemplate };

export const ProgrammePage: React.FC = () => {
  const navigate = useNavigate();
  const [selectedWeek, setSelectedWeek] = useState<number | null>(null);
  const [viewFilter, setViewFilter] = useState<'active' | 'archived'>('active');
  const [rulesOpen, setRulesOpen] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(true);
  const [templateEditorOpen, setTemplateEditorOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<ProgrammeTemplate | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [actionLoading, setActionLoading] = useState(false);
  const [reopenTarget, setReopenTarget] = useState<ScheduledWorkout | null>(null);
  const [reopenLoading, setReopenLoading] = useState(false);
  const { showToast } = useUndoToast();

  const [copyOpen, setCopyOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [saveTplOpen, setSaveTplOpen] = useState(false);
  const [sessionModalOpen, setSessionModalOpen] = useState(false);
  const [editingSession, setEditingSession] = useState<ScheduledWorkout | null>(null);
  const [editingWeekMeta, setEditingWeekMeta] = useState(false);
  const [weekNameInput, setWeekNameInput] = useState('');
  const [weekPhaseInput, setWeekPhaseInput] = useState('');
  const [weekDescInput, setWeekDescInput] = useState('');

  const { workoutPlans, workoutWeeks, programmeTemplates: templates, scheduledWorkouts } =
    useCloudStore();
  const plan = workoutPlans[0];
  const weeks = useMemo(
    () => [...workoutWeeks].sort((a, b) => a.weekNumber - b.weekNumber),
    [workoutWeeks]
  );
  const scheduled = useMemo(
    () => sortScheduledChronologically(scheduledWorkouts),
    [scheduledWorkouts]
  );

  const activeWeeksList = useMemo(
    () => (weeks ?? []).filter((w) => w.status !== 'archived'),
    [weeks]
  );
  const archivedWeeksList = useMemo(
    () => (weeks ?? []).filter((w) => w.status === 'archived'),
    [weeks]
  );
  const visibleWeeks = viewFilter === 'archived' ? archivedWeeksList : activeWeeksList;

  const currentWeekNum = useMemo(() => {
    const nums = visibleWeeks.map((w) => w.weekNumber);
    if (selectedWeek && nums.includes(selectedWeek)) return selectedWeek;
    if (viewFilter === 'active' && scheduled) {
      const activeMatch = scheduled.find(
        (s) => (s.status === 'pending' || s.status === 'in_progress') && nums.includes(s.weekNumber)
      );
      if (activeMatch) return activeMatch.weekNumber;
    }
    return nums[nums.length - 1] ?? 1;
  }, [visibleWeeks, selectedWeek, viewFilter, scheduled]);

  const weekDays = useMemo(
    () => sortScheduledChronologically((scheduled ?? []).filter((s) => s.weekNumber === currentWeekNum)),
    [scheduled, currentWeekNum]
  );

  const calendarWeekGroups = useMemo(() => groupSessionsByCalendarWeek(weekDays), [weekDays]);

  // Detect duplicate sessions on the same date/title (e.g. "(Copy)") for user review
  const duplicateCandidates = useMemo(() => {
    const seen = new Map<string, ScheduledWorkout>();
    const dupes: ScheduledWorkout[] = [];
    for (const s of weekDays) {
      const baseTitle = s.title.replace(/\s*\(Copy\)$/i, '').trim().toLowerCase();
      const key = `${s.scheduledDate}::${baseTitle}`;
      if (seen.has(key)) {
        dupes.push(s);
      } else {
        seen.set(key, s);
      }
    }
    return dupes;
  }, [weekDays]);

  if (!scheduled || !plan || !weeks || !templates) {
    return <div className="py-12 text-center text-sm text-[#9CA3AF]">Loading programme…</div>;
  }

  const activeWeekObj = weeks.find((w) => w.weekNumber === currentWeekNum);
  const displayedWeekRange = getWeekDateRange(activeWeekObj, weekDays);
  const activeWeekIdentity = activeWeekObj
    ? resolveWeekPhaseAndTitle(activeWeekObj)
    : { phaseName: 'Training Block', weekTitle: `Week ${currentWeekNum}` };
  const trainingSessionsInWeek = weekDays.filter((s) => !s.isRecoveryDay);
  const completedInWeek = trainingSessionsInWeek.filter((s) => s.status === 'completed').length;

  const nextDefaultStartDate = (() => {
    const maxDate = scheduled.map((s) => s.scheduledDate).sort().pop() ?? '2026-12-27';
    return addDaysISO(maxDate, 1);
  })();

  const handleOpenOrStart = async (schedId: string, sessionId: string | null) => {
    if (sessionId) {
      const sched = scheduled?.find((s) => s.id === schedId);
      if (sched?.status === 'skipped') {
        await updateScheduledWorkoutStatus(schedId, 'in_progress');
      }
      navigate(`/session/${sessionId}`);
      return;
    }
    const sess = await startSessionFromSchedule(schedId);
    navigate(`/session/${sess.id}`);
  };

  const handleSkipToggle = async (schedId: string, currentStatus: WorkoutStatus) => {
    const next: WorkoutStatus = currentStatus === 'skipped' ? 'pending' : 'skipped';
    await updateScheduledWorkoutStatus(schedId, next);
    showToast({
      message: next === 'skipped' ? 'Session marked Skipped.' : 'Session restored to Pending.',
      onUndo: async () => {
        await updateScheduledWorkoutStatus(schedId, currentStatus);
      },
    });
  };

  const handleSaveWeekMeta = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWeekObj) return;
    await updateWeek(activeWeekObj.id, {
      name: weekNameInput.trim() || activeWeekObj.name,
      phaseName: weekPhaseInput.trim() || resolveWeekPhaseAndTitle(activeWeekObj).phaseName,
      description: weekDescInput.trim(),
    });
    setEditingWeekMeta(false);
  };

  const executePendingAction = async () => {
    if (!pendingAction) return;
    setActionLoading(true);
    try {
      if (pendingAction.type === 'delete_week' && activeWeekObj) {
        const res = await deleteWeekSafely(activeWeekObj.id);
        if (!res.deleted) {
          setFeedback(res.reason ?? 'Unable to delete week.');
        } else {
          setSelectedWeek(null);
          setFeedback(`Deleted ${activeWeekObj.name}.`);
        }
      } else if (pendingAction.type === 'archive_week' && activeWeekObj) {
        const prevStatus = activeWeekObj.status;
        await updateWeek(activeWeekObj.id, { status: pendingAction.nextStatus });
        showToast({
          message:
            pendingAction.nextStatus === 'archived'
              ? `Archived ${activeWeekObj.name}.`
              : `Restored ${activeWeekObj.name}.`,
          onUndo: async () => {
            await updateWeek(activeWeekObj.id, { status: prevStatus });
          },
        });
      } else if (pendingAction.type === 'delete_session') {
        const res = await deleteScheduledSessionSafely(pendingAction.session.id);
        if (!res.deleted) {
          setFeedback(res.reason ?? 'Unable to delete session.');
        } else {
          setFeedback(`Removed "${pendingAction.session.title}".`);
        }
      } else if (pendingAction.type === 'copy_session') {
        await duplicateScheduledSession(pendingAction.session.id, pendingAction.session.scheduledDate);
        setFeedback(`Created independent copy of "${pendingAction.session.title}".`);
      } else if (pendingAction.type === 'delete_template') {
        const res = await deleteProgrammeTemplate(pendingAction.template.id);
        if (!res.deleted) {
          setFeedback(res.reason ?? 'Unable to delete template.');
        } else {
          setFeedback(`Deleted template "${pendingAction.template.name}".`);
        }
      }
    } finally {
      setActionLoading(false);
      setPendingAction(null);
    }
  };

  const confirmDialogProps = (() => {
    if (!pendingAction) return null;
    if (pendingAction.type === 'delete_week' && activeWeekObj) {
      return {
        variant: 'danger' as const,
        title: 'Delete Workout Week?',
        targetName: `Week ${activeWeekObj.weekNumber}`,
        description: `You are about to permanently delete Week ${activeWeekObj.weekNumber} and its unstarted scheduled workouts.`,
        consequence:
          'Weeks containing completed workout sessions are protected and cannot be deleted. Historical records are never removed.',
        confirmLabel: 'Confirm Delete',
      };
    }
    if (pendingAction.type === 'archive_week' && activeWeekObj) {
      const archiving = pendingAction.nextStatus === 'archived';
      return {
        variant: 'warning' as const,
        title: archiving ? 'Archive Workout Week?' : 'Restore Workout Week?',
        targetName: `Week ${activeWeekObj.weekNumber}`,
        description: archiving
          ? 'This week will move to your Archived view.'
          : 'This week will return to your Active view.',
        consequence: 'All historical workout sessions, sets, and analytics remain completely intact.',
        confirmLabel: archiving ? 'Confirm Archive' : 'Restore Week',
      };
    }
    if (pendingAction.type === 'delete_session') {
      const s = pendingAction.session;
      const weekday = getWeekdayNameFromISO(s.scheduledDate);
      return {
        variant: 'danger' as const,
        title: 'Delete Workout Session?',
        targetName: `${weekday} — ${s.title} (${s.scheduledDate})`,
        description: `You are about to delete "${s.title}" from Week ${s.weekNumber}.`,
        consequence:
          'Completed historical sessions are protected and cannot be deleted. Removing a pending or recovery slot only affects this schedule.',
        confirmLabel: 'Confirm Delete',
      };
    }
    if (pendingAction.type === 'copy_session') {
      const s = pendingAction.session;
      const weekday = getWeekdayNameFromISO(s.scheduledDate);
      return {
        variant: 'primary' as const,
        title: 'Copy Workout Session?',
        targetName: `Source: ${weekday} — ${s.title} (${s.scheduledDate})`,
        description: `Creates an independent copy "${s.title} (Copy)" in Week ${s.weekNumber} with prescribed targets only.`,
        consequence: 'Historical repetitions and completed set statuses will NOT be copied.',
        confirmLabel: 'Confirm Copy',
      };
    }
    if (pendingAction.type === 'delete_template') {
      const t = pendingAction.template;
      return {
        variant: 'danger' as const,
        title: 'Delete Programme Template?',
        targetName: t.name,
        description: `You are about to delete the saved template "${t.name}".`,
        consequence: 'Existing weeks and historical workout sessions created from this template will not be affected.',
        confirmLabel: 'Confirm Delete',
      };
    }
    return null;
  })();

  return (
    <div className="space-y-6 min-w-0">
      {/* A. My Workouts Header & Primary Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#C4F82A]">
            My Workouts
          </p>
          <h1 className="text-2xl font-bold text-[#F4F5F7] mt-1">Workout Schedule</h1>
          <p className="text-xs text-[#9CA3AF] mt-1">
            View your upcoming workouts, start a session, or plan your weekly schedule.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <CalendarPlus className="h-4 w-4" />
            <span>New Week</span>
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setCopyOpen(true)}>
            <Copy className="h-4 w-4" />
            <span>Copy Week</span>
          </Button>
        </div>
      </div>

      {/* Integrated Active / Archived Navigation + Week Selector */}
      <div className="space-y-3">
        <div className="inline-flex rounded-xl border border-[#262A32] bg-[#15171B] p-1 gap-1">
          <button
            type="button"
            onClick={() => {
              setViewFilter('active');
              setSelectedWeek(null);
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              viewFilter === 'active'
                ? 'bg-[#C4F82A] text-[#0D0E10]'
                : 'text-[#9CA3AF] hover:text-[#F4F5F7]'
            }`}
          >
            Active ({activeWeeksList.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setViewFilter('archived');
              setSelectedWeek(null);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              viewFilter === 'archived'
                ? 'bg-[#C4F82A] text-[#0D0E10]'
                : 'text-[#9CA3AF] hover:text-[#F4F5F7]'
            }`}
          >
            <Archive className="h-3.5 w-3.5" />
            <span>Archived ({archivedWeeksList.length})</span>
          </button>
        </div>

        {visibleWeeks.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pb-1">
            {visibleWeeks.map((wObj) => (
              <button
                key={wObj.id}
                type="button"
                onClick={() => {
                  setSelectedWeek(wObj.weekNumber);
                  setEditingWeekMeta(false);
                }}
                className={`px-3.5 py-2 rounded-lg text-xs font-semibold border transition-colors shrink-0 whitespace-nowrap cursor-pointer inline-flex items-center gap-1.5 ${
                  wObj.weekNumber === currentWeekNum
                    ? 'bg-[#C4F82A] text-[#0D0E10] border-[#C4F82A]'
                    : 'bg-[#15171B] text-[#9CA3AF] border-[#262A32] hover:text-[#F4F5F7]'
                }`}
              >
                <span>Week {wObj.weekNumber}</span>
                {wObj.status === 'archived' && <Archive className="h-3 w-3" />}
              </button>
            ))}
          </div>
        )}
      </div>

      {feedback && (
        <div
          role="status"
          className="rounded-lg border border-[#262A32] bg-[#15171B] px-3.5 py-2.5 text-xs text-[#F4F5F7] flex items-center justify-between gap-3"
        >
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-[#9CA3AF] hover:text-[#F4F5F7] shrink-0 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {viewFilter === 'archived' && visibleWeeks.length === 0 ? (
        <Card className="p-8 text-center space-y-3">
          <Archive className="h-8 w-8 text-[#9CA3AF] mx-auto" />
          <p className="text-sm font-medium text-[#F4F5F7]">No archived programmes</p>
          <p className="text-xs text-[#9CA3AF]">
            Archiving a completed week keeps all historical sessions intact while decluttering your active view.
          </p>
          <Button size="sm" variant="secondary" onClick={() => setViewFilter('active')}>
            Return to Active Weeks
          </Button>
        </Card>
      ) : (
        <>
          {/* Duplicate Session Detection Notice */}
          {duplicateCandidates.length > 0 && (
            <div className="rounded-xl border border-[#F59E0B]/40 bg-[#F59E0B]/10 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div className="flex items-start gap-2.5 min-w-0">
                <AlertTriangle className="h-4 w-4 text-[#F59E0B] shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <p className="font-semibold text-[#F4F5F7]">
                    Duplicate session detected in Week {currentWeekNum}
                  </p>
                  <p className="text-[#9CA3AF]">
                    Found {duplicateCandidates.length} duplicate entry ({duplicateCandidates.map((d) => `${d.dayName}: ${d.title}`).join(', ')}). Preserved for your review.
                  </p>
                </div>
              </div>
              <Button
                size="sm"
                variant="secondary"
                className="shrink-0 self-start sm:self-auto"
                onClick={() =>
                  setPendingAction({ type: 'delete_session', session: duplicateCandidates[0] })
                }
              >
                Review & Remove Copy
              </Button>
            </div>
          )}

          {/* C. Selected Week Summary */}
          <Card className="p-4 sm:p-5 space-y-3">
            {editingWeekMeta && activeWeekObj ? (
              <form onSubmit={(e) => void handleSaveWeekMeta(e)} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    required
                    value={weekNameInput}
                    onChange={(e) => setWeekNameInput(e.target.value)}
                    aria-label="Week name"
                    className="w-full rounded-lg border border-[#262A32] bg-[#0D0E10] px-3 py-2 text-sm text-[#F4F5F7]"
                  />
                  <input
                    type="text"
                    value={weekDescInput}
                    onChange={(e) => setWeekDescInput(e.target.value)}
                    aria-label="Week description"
                    placeholder="Week description"
                    className="w-full rounded-lg border border-[#262A32] bg-[#0D0E10] px-3 py-2 text-sm text-[#F4F5F7]"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <Button type="button" size="sm" variant="secondary" onClick={() => setEditingWeekMeta(false)}>
                    Cancel
                  </Button>
                  <Button type="submit" size="sm">
                    Save Week
                  </Button>
                </div>
              </form>
            ) : (
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-semibold text-[#F4F5F7]">
                      Week {currentWeekNum}
                    </h2>
                    {activeWeekObj?.status === 'archived' && <Badge variant="warning">Archived</Badge>}
                    <span className="text-xs text-[#9CA3AF] tabular-nums">
                      {completedInWeek}/{trainingSessionsInWeek.length} workouts done
                    </span>
                  </div>
                  <p className="text-xs text-[#9CA3AF]">
                    <span className="tabular-nums whitespace-nowrap">
                      {displayedWeekRange?.startDate} → {displayedWeekRange?.endDate}
                    </span>
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setEditingSession(null);
                      setSessionModalOpen(true);
                    }}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add Session</span>
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => setSaveTplOpen(true)}>
                    <BookmarkPlus className="h-3.5 w-3.5" />
                    <span>Save Template</span>
                  </Button>

                  {activeWeekObj && (
                    <ActionMenu
                      triggerLabel="Manage week actions"
                      triggerContent={
                        <>
                          <MoreVertical className="h-4 w-4" />
                          <span>Manage</span>
                        </>
                      }
                      items={[
                        {
                          id: 'edit-week',
                          label: 'Edit Week Details',
                          icon: Edit3,
                          onSelect: () => {
                            setWeekPhaseInput(activeWeekIdentity.phaseName);
                            setWeekNameInput(activeWeekObj.name);
                            setWeekDescInput(activeWeekObj.description);
                            setEditingWeekMeta(true);
                          },
                        },
                        {
                          id: 'archive-week',
                          label: activeWeekObj.status === 'archived' ? 'Restore to Active' : 'Archive Week',
                          icon: activeWeekObj.status === 'archived' ? ArchiveRestore : Archive,
                          tone: activeWeekObj.status === 'archived' ? 'default' : 'warning',
                          onSelect: () =>
                            setPendingAction({
                              type: 'archive_week',
                              nextStatus: activeWeekObj.status === 'archived' ? 'active' : 'archived',
                            }),
                        },
                        {
                          id: 'delete-week',
                          label: 'Delete Week…',
                          icon: Trash2,
                          tone: 'danger',
                          onSelect: () => setPendingAction({ type: 'delete_week' }),
                        },
                      ]}
                    />
                  )}
                </div>
              </div>
            )}
          </Card>

          {/* D. Weekly Schedule */}
          {weekDays.length === 0 ? (
            <Card className="p-8 text-center space-y-3">
              <p className="text-sm text-[#9CA3AF]">No sessions scheduled in Week {currentWeekNum} yet.</p>
              <Button
                size="sm"
                onClick={() => {
                  setEditingSession(null);
                  setSessionModalOpen(true);
                }}
              >
                <Plus className="h-4 w-4" />
                Add First Session
              </Button>
            </Card>
          ) : (
            <div className="space-y-5">
              {calendarWeekGroups.map((calGroup, groupIdx) => (
                <div key={`${calGroup.startDate}-${calGroup.endDate}`} className="space-y-3">
                  {calendarWeekGroups.length > 1 && (
                    <div className="flex items-center justify-between gap-2 px-1">
                      <span className="text-xs font-semibold uppercase tracking-wider text-[#9CA3AF]">
                        Calendar Week {groupIdx + 1}
                      </span>
                      <span className="text-xs text-[#9CA3AF] tabular-nums">
                        {calGroup.startDate} → {calGroup.endDate}
                      </span>
                    </div>
                  )}
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                    {calGroup.sessions.map((day) => {
                const st = STATUS_BADGE[day.status];
                const weekdayLabel = getWeekdayNameFromISO(day.scheduledDate);
                return (
                  <Card
                    key={day.id}
                    className={`p-4 flex flex-col justify-between gap-4 min-w-0 ${
                      day.isRecoveryDay ? 'bg-[#121418] border-dashed' : ''
                    }`}
                  >
                    <div className="space-y-2 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold uppercase tracking-wider text-[#C4F82A] whitespace-nowrap">
                          {weekdayLabel} · <span className="text-[#9CA3AF] font-normal tabular-nums">{day.scheduledDate}</span>
                        </span>
                        <Badge variant={st.variant} className="shrink-0 whitespace-nowrap">
                          {st.label}
                        </Badge>
                      </div>

                      <h3 className="text-base font-semibold text-[#F4F5F7] leading-snug">{day.title}</h3>
                      <p className="text-xs text-[#9CA3AF] leading-relaxed">{day.focusLabel}</p>

                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {day.category && <Badge variant="default">{day.category}</Badge>}
                        {!day.isRecoveryDay && (
                          <Badge variant="default">
                            {resolveExercisesForSchedule(day).length} exercises
                          </Badge>
                        )}
                        {day.isPreMatch && (
                          <Badge variant="warning">
                            <ShieldAlert className="h-3 w-3" />
                            Pre-Match Protocol
                          </Badge>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#262A32]">
                      {!day.isRecoveryDay ? (
                        <Button
                          size="sm"
                          variant={day.status === 'completed' ? 'secondary' : 'primary'}
                          onClick={() => void handleOpenOrStart(day.id, day.sessionId)}
                        >
                          {day.status === 'completed' ? (
                            <>
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              <span>Review</span>
                            </>
                          ) : day.status === 'in_progress' ? (
                            <>
                              <Clock className="h-3.5 w-3.5" />
                              <span>Resume</span>
                            </>
                          ) : (
                            <>
                              <Play className="h-3.5 w-3.5 fill-current" />
                              <span>Start</span>
                            </>
                          )}
                        </Button>
                      ) : (
                        <span className="text-xs text-[#9CA3AF]">0 Weight Sets · Active Rest</span>
                      )}

                      <div className="flex items-center gap-1.5">
                        {!day.isRecoveryDay && day.status !== 'completed' && !day.sessionId && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => void handleSkipToggle(day.id, day.status)}
                          >
                            <SkipForward className="h-3.5 w-3.5" />
                            <span>{day.status === 'skipped' ? 'Restore' : 'Skip'}</span>
                          </Button>
                        )}

                        <ActionMenu
                          triggerLabel={`Actions for ${day.title}`}
                          triggerContent={<MoreVertical className="h-3.5 w-3.5" />}
                          items={[
                            ...(day.status === 'completed' && day.sessionId
                              ? [
                                  {
                                    id: 'reopen',
                                    label: 'Reopen Session…',
                                    icon: RotateCcw,
                                    tone: 'warning' as const,
                                    onSelect: () => setReopenTarget(day),
                                  },
                                ]
                              : []),
                            ...(day.status === 'skipped'
                              ? [
                                  {
                                    id: 'restore-pending',
                                    label: 'Restore to Pending',
                                    icon: RotateCcw,
                                    onSelect: () => void handleSkipToggle(day.id, day.status),
                                  },
                                ]
                              : []),
                            ...(day.status === 'in_progress' && day.sessionId
                              ? [
                                  {
                                    id: 'return-pending',
                                    label: 'Return to Pending',
                                    icon: RotateCcw,
                                    onSelect: async () => {
                                      await reopenSession(day.sessionId!, 'pending');
                                      showToast({ message: 'Session returned to Pending.' });
                                    },
                                  },
                                ]
                              : []),
                            {
                              id: 'edit',
                              label: 'Edit Session',
                              icon: Edit3,
                              onSelect: () => {
                                setEditingSession(day);
                                setSessionModalOpen(true);
                              },
                            },
                            {
                              id: 'copy',
                              label: 'Duplicate Session…',
                              icon: Copy,
                              onSelect: () => setPendingAction({ type: 'copy_session', session: day }),
                            },
                            ...(day.status !== 'completed'
                              ? [
                                  {
                                    id: 'delete',
                                    label: 'Delete Session…',
                                    icon: Trash2,
                                    tone: 'danger' as const,
                                    onSelect: () =>
                                      setPendingAction({ type: 'delete_session', session: day }),
                                  },
                                ]
                              : []),
                          ]}
                        />
                      </div>
                    </div>
                  </Card>
                );
              })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {/* E. Saved Programme Templates */}
      <Card className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setTemplatesOpen((v) => !v)}
            className="flex items-center gap-2.5 text-left cursor-pointer min-w-0"
          >
            <BookmarkPlus className="h-4 w-4 text-[#C4F82A] shrink-0" />
            <span className="text-sm font-semibold text-[#F4F5F7]">
              Saved Programme Templates ({templates.length})
            </span>
            {templatesOpen ? (
              <ChevronUp className="h-4 w-4 text-[#9CA3AF] shrink-0" />
            ) : (
              <ChevronDown className="h-4 w-4 text-[#9CA3AF] shrink-0" />
            )}
          </button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setEditingTemplate(null);
              setTemplateEditorOpen(true);
              setTemplatesOpen(true);
            }}
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New Template</span>
          </Button>
        </div>

        {templatesOpen && (
          <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-3 pt-3 border-t border-[#262A32]">
            {templates.map((tpl) => {
              const totalExercises = tpl.days.reduce(
                (sum, d) => sum + (d.isRecoveryDay ? 0 : d.exercises.length),
                0
              );
              const trainingDays = tpl.days.filter((d) => !d.isRecoveryDay).length;
              return (
                <div
                  key={tpl.id}
                  className="rounded-lg border border-[#262A32] bg-[#0D0E10] p-3.5 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-[#F4F5F7]">{tpl.name}</span>
                      {tpl.isDefault && <Badge variant="accent">Original 6-Day</Badge>}
                    </div>
                    {tpl.description && (
                      <p className="text-xs text-[#9CA3AF]">{tpl.description}</p>
                    )}
                    <p className="text-[11px] text-[#9CA3AF] tabular-nums">
                      {trainingDays} workout day{trainingDays === 1 ? '' : 's'} · {totalExercises} exercises
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#262A32]/70">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setEditingTemplate(tpl);
                        setTemplateEditorOpen(true);
                      }}
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      <span>{tpl.isDefault ? 'Inspect' : 'Edit'}</span>
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={async () => {
                        const copy = await duplicateProgrammeTemplate(tpl.id);
                        showToast({ message: `Created template "${copy.name}".` });
                      }}
                    >
                      <Copy className="h-3.5 w-3.5" />
                      <span>Duplicate</span>
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={async () => {
                        const res = await createWeekFromTemplate(tpl.id, {
                          name: `Week from ${tpl.name}`,
                          description: tpl.description,
                          startDate: nextDefaultStartDate,
                        });
                        setViewFilter('active');
                        setSelectedWeek(res.week.weekNumber);
                        showToast({
                          message: `Created Week ${res.week.weekNumber} from "${tpl.name}".`,
                        });
                      }}
                    >
                      <CalendarPlus className="h-3.5 w-3.5 text-[#C4F82A]" />
                      <span>Use in New Week</span>
                    </Button>
                    {!tpl.isDefault && (
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Delete template ${tpl.name}`}
                        onClick={() => setPendingAction({ type: 'delete_template', template: tpl })}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-[#EF4444]" />
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* F. Progression & Recovery Rules Reference */}
      <Card className="p-4">
        <button
          type="button"
          onClick={() => setRulesOpen((v) => !v)}
          className="w-full flex items-center justify-between text-left cursor-pointer"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <BookOpen className="h-4 w-4 text-[#C4F82A] shrink-0" />
            <span className="text-sm font-semibold text-[#F4F5F7]">
              Progression & Recovery Rules ({plan.rules.length})
            </span>
          </div>
          {rulesOpen ? (
            <ChevronUp className="h-4 w-4 text-[#9CA3AF] shrink-0" />
          ) : (
            <ChevronDown className="h-4 w-4 text-[#9CA3AF] shrink-0" />
          )}
        </button>

        {rulesOpen && (
          <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-3 pt-3 border-t border-[#262A32]">
            {plan.rules.map((rule) => (
              <div
                key={rule.id}
                className="rounded-lg border border-[#262A32] bg-[#0D0E10] p-3.5 space-y-1.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#C4F82A]">
                    {rule.ruleNumber} · {rule.principle}
                  </span>
                  <Badge variant="default">{rule.targetThreshold}</Badge>
                </div>
                <p className="text-xs text-[#F4F5F7] leading-relaxed">{rule.protocol}</p>
                <p className="text-[11px] text-[#9CA3AF]">{rule.coachingContext}</p>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Reopen Completed Session Dialog */}
      {reopenTarget && reopenTarget.sessionId && (
        <ReopenSessionDialog
          open={Boolean(reopenTarget)}
          sessionTitle={reopenTarget.title}
          sessionDate={reopenTarget.scheduledDate}
          loading={reopenLoading}
          onCancel={() => setReopenTarget(null)}
          onConfirm={async (destination) => {
            setReopenLoading(true);
            try {
              await reopenSession(reopenTarget.sessionId!, destination);
              showToast({
                message: `Session reopened as ${destination === 'in_progress' ? 'In Progress' : 'Pending'}.`,
              });
              setReopenTarget(null);
            } finally {
              setReopenLoading(false);
            }
          }}
        />
      )}

      {/* Confirmation Dialog */}
      {confirmDialogProps && (
        <ConfirmDialog
          open={Boolean(pendingAction)}
          variant={confirmDialogProps.variant}
          title={confirmDialogProps.title}
          targetName={confirmDialogProps.targetName}
          description={confirmDialogProps.description}
          consequence={confirmDialogProps.consequence}
          confirmLabel={confirmDialogProps.confirmLabel}
          loading={actionLoading}
          onCancel={() => setPendingAction(null)}
          onConfirm={executePendingAction}
        />
      )}

      {/* Modals */}
      <CopyWeekModal
        open={copyOpen}
        sourceWeekNumber={currentWeekNum}
        sourceSessions={weekDays}
        defaultStartDate={nextDefaultStartDate}
        onClose={() => setCopyOpen(false)}
        onCreated={(newWk) => {
          setViewFilter('active');
          setSelectedWeek(newWk);
        }}
      />

      <CreateWeekModal
        open={createOpen}
        templates={templates}
        defaultStartDate={nextDefaultStartDate}
        onClose={() => setCreateOpen(false)}
        onCreated={(newWk) => {
          setViewFilter('active');
          setSelectedWeek(newWk);
        }}
      />

      <SaveTemplateModal
        open={saveTplOpen}
        weekNumber={currentWeekNum}
        onClose={() => setSaveTplOpen(false)}
      />

      <SessionModal
        open={sessionModalOpen}
        weekNumber={currentWeekNum}
        editing={editingSession}
        defaultDate={activeWeekObj?.startDate ?? nextDefaultStartDate}
        onClose={() => setSessionModalOpen(false)}
      />

      <TemplateEditorModal
        open={templateEditorOpen}
        editing={editingTemplate}
        onClose={() => setTemplateEditorOpen(false)}
        onSaved={(tpl) => {
          showToast({ message: `Saved template "${tpl.name}".` });
        }}
      />
    </div>
  );
};
