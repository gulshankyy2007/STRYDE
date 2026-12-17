import React from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Calendar,
  CheckCircle2,
  Dumbbell,
  Flame,
  Play,
  ShieldAlert,
  TrendingUp,
} from 'lucide-react';
import { useCloudStore } from '../services/cloudStore';
import { computeDashboardMetrics, computePhaseAnalyticsSeries } from '../services/analyticsService';
import { startSessionFromSchedule } from '../services/workoutRepository';
import {
  formatMicrocycleLabel,
  getWeekdayNameFromISO,
  resolveMicrocyclePhaseMap,
  sortScheduledChronologically,
} from '../utils/calendarDate';
import { Badge, Button, Card, PageHeader } from '../components/ui/primitives';

export const DashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const {
    user,
    workoutWeeks,
    scheduledWorkouts,
    workoutSessions,
    exerciseLogs: logs,
    setRecords: sets,
    loading,
    hydrated,
  } = useCloudStore();

  const athleteName = user?.name || 'Athlete';
  const scheduled = sortScheduledChronologically(scheduledWorkouts);
  const sessions = [...workoutSessions].sort((a, b) => b.sessionDate.localeCompare(a.sessionDate));

  if (loading && !hydrated) {
    return (
      <div className="py-16 text-center text-sm text-[#9CA3AF]">
        Loading STRYDE training journal…
      </div>
    );
  }

  const metrics = computeDashboardMetrics(sessions, logs, sets, scheduled);
  const phaseByWeek = resolveMicrocyclePhaseMap(workoutWeeks);
  const phaseSeries = computePhaseAnalyticsSeries(scheduled, sessions, logs, sets, workoutWeeks);

  const activeWeekNum =
    scheduled.find((s) => s.status === 'in_progress' || s.status === 'pending')?.weekNumber ??
    Math.max(...scheduled.map((s) => s.weekNumber), 1);

  const activePhaseName = phaseByWeek.get(activeWeekNum) ?? 'Training Phase';
  const activePhaseStats = phaseSeries.find((p) => p.phaseName === activePhaseName);

  const currentWeekItems = scheduled.filter((s) => s.weekNumber === activeWeekNum);
  const trainingDaysInWeek = currentWeekItems.filter((s) => !s.isRecoveryDay);
  const completedInWeek = trainingDaysInWeek.filter((s) => s.status === 'completed').length;
  const completionPct =
    trainingDaysInWeek.length > 0
      ? Math.round((completedInWeek / trainingDaysInWeek.length) * 100)
      : 0;

  const inProgressItem = scheduled.find((s) => s.status === 'in_progress');
  const nextPendingItem = scheduled.find((s) => s.status === 'pending' && !s.isRecoveryDay);
  const todayTarget = inProgressItem ?? nextPendingItem ?? scheduled[scheduled.length - 1];

  const upcomingAnchorDate = todayTarget?.scheduledDate ?? '';
  const upcomingItems = scheduled
    .filter(
      (s) =>
        s.id !== todayTarget?.id &&
        (s.status === 'pending' ||
          (s.status === 'recovery' && s.scheduledDate >= upcomingAnchorDate))
    )
    .slice(0, 3);

  const recentSessions = sessions.slice(0, 5);
  const totalCompletedSessions = sessions.filter((s) => s.status === 'completed').length;

  const handleQuickStart = async (schedId: string, existingSessionId: string | null) => {
    if (existingSessionId) {
      navigate(`/session/${existingSessionId}`);
      return;
    }
    const created = await startSessionFromSchedule(schedId);
    navigate(`/session/${created.id}`);
  };

  return (
    <div className="space-y-6 min-w-0">
      <PageHeader
        eyebrow={`${activePhaseName} · ${formatMicrocycleLabel(activeWeekNum)}`}
        title={`Ready to train, ${athleteName}`}
        subtitle="Your training. Your progress. Your journey."
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => navigate('/programme')}>
              <Calendar className="h-4 w-4" />
              <span>Programme</span>
            </Button>
            <Button variant="secondary" size="sm" onClick={() => navigate('/history')}>
              <TrendingUp className="h-4 w-4" />
              <span>Analytics</span>
            </Button>
          </>
        }
      />

      {/* Primary Action + Stats Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Today's / Next Workout Hero Card */}
        <Card className="lg:col-span-2 p-5 sm:p-6 flex flex-col justify-between gap-5 border-l-4 border-l-[#C4F82A]">
          <div className="space-y-2.5 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Badge variant={todayTarget?.status === 'in_progress' ? 'accent' : 'info'}>
                {todayTarget?.status === 'in_progress'
                  ? 'In Progress'
                  : todayTarget?.status === 'completed'
                  ? 'Latest Completed'
                  : todayTarget?.status === 'recovery'
                  ? 'Recovery Day'
                  : 'Next Scheduled Workout'}
              </Badge>
              {todayTarget?.isPreMatch && (
                <Badge variant="warning">
                  <ShieldAlert className="h-3 w-3" />
                  Pre-Match Protocol (-50% Leg Vol)
                </Badge>
              )}
            </div>

            <h2 className="text-xl sm:text-2xl font-bold text-[#F4F5F7] pt-0.5">
              {todayTarget?.title ?? 'No workout scheduled'}
            </h2>
            <p className="text-sm text-[#9CA3AF] leading-relaxed">
              <span className="text-[#F4F5F7] font-medium">
                {todayTarget ? `${phaseByWeek.get(todayTarget.weekNumber) ?? activePhaseName} · ${formatMicrocycleLabel(todayTarget.weekNumber)}` : ''}
              </span>{' '}
              · {todayTarget ? getWeekdayNameFromISO(todayTarget.scheduledDate) : ''} ({todayTarget?.scheduledDate}) — {todayTarget?.focusLabel}
            </p>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-[#262A32]">
            <div className="text-xs text-[#9CA3AF]">
              Target: <span className="text-[#F4F5F7] font-medium">1–2 RIR</span> · Overload:{' '}
              <span className="text-[#F4F5F7] font-medium">+1–2 kg Double Progression</span>
            </div>
            {todayTarget && !todayTarget.isRecoveryDay && (
              <Button
                size="lg"
                onClick={() => void handleQuickStart(todayTarget.id, todayTarget.sessionId)}
                className="w-full sm:w-auto"
              >
                <Play className="h-4 w-4 fill-current" />
                <span>
                  {todayTarget.status === 'in_progress'
                    ? 'Resume Session'
                    : todayTarget.sessionId
                    ? 'Open Session'
                    : 'Start Workout'}
                </span>
              </Button>
            )}
          </div>
        </Card>

        {/* Microcycle & Phase Completion Summary Card */}
        <Card className="p-5 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div>
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-[#9CA3AF]">
                  {formatMicrocycleLabel(activeWeekNum)} Completion
                </span>
                <Flame className="h-4 w-4 text-[#C4F82A]" />
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-3xl font-bold font-display tabular-nums text-[#F4F5F7]">
                  {completionPct}%
                </span>
                <span className="text-xs text-[#9CA3AF] tabular-nums">
                  {completedInWeek} / {trainingDaysInWeek.length} sessions
                </span>
              </div>
              <div className="mt-2.5 h-2 w-full rounded-full bg-[#0D0E10] overflow-hidden border border-[#262A32]">
                <div
                  className="h-full bg-[#C4F82A] transition-all duration-300"
                  style={{ width: `${completionPct}%` }}
                />
              </div>
            </div>

            {activePhaseStats && (
              <div className="flex items-center justify-between text-xs pt-1 border-t border-[#262A32]/60">
                <span className="text-[#9CA3AF]">Phase: {activePhaseName}</span>
                <span className="font-semibold text-[#F4F5F7] tabular-nums">
                  {activePhaseStats.completionPct}% ({activePhaseStats.completedWorkouts}/{activePhaseStats.totalWorkouts})
                </span>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 pt-3 border-t border-[#262A32]">
            <div>
              <p className="text-xs text-[#9CA3AF]">Total Logged</p>
              <p className="text-base font-bold tabular-nums text-[#F4F5F7] mt-0.5">
                {totalCompletedSessions} sessions
              </p>
            </div>
            <div>
              <p className="text-xs text-[#9CA3AF]">Working Sets</p>
              <p className="text-base font-bold tabular-nums text-[#C4F82A] mt-0.5">
                {metrics.totalWorkingSets} sets
              </p>
            </div>
            <div>
              <p className="text-xs text-[#9CA3AF]">Weighted Volume</p>
              <p className="text-sm font-semibold tabular-nums text-[#F4F5F7] mt-0.5">
                {metrics.totalVolumeKg.toLocaleString()} kg
              </p>
            </div>
            <div>
              <p className="text-xs text-[#9CA3AF]">Active Streak</p>
              <p className="text-sm font-semibold tabular-nums text-[#22C55E] mt-0.5">
                {metrics.currentStreak} workouts
              </p>
            </div>
          </div>
        </Card>
      </div>

      {/* Upcoming & Recent Sessions */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-[#F4F5F7]">Upcoming Schedule</h2>
            <button
              type="button"
              onClick={() => navigate('/programme')}
              className="text-xs font-semibold text-[#C4F82A] hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              View Programme <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
          {upcomingItems.length === 0 ? (
            <p className="text-sm text-[#9CA3AF]">
              All scheduled sessions for this microcycle are complete. Create or copy a microcycle in Programme.
            </p>
          ) : (
            <div className="space-y-2.5">
              {upcomingItems.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-[#262A32] bg-[#0D0E10] px-3.5 py-3"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-[#C4F82A]">
                        {getWeekdayNameFromISO(item.scheduledDate)}
                      </span>
                      <span className="text-xs text-[#9CA3AF] tabular-nums">
                        {item.scheduledDate}
                      </span>
                      <Badge variant="default">M{item.weekNumber}</Badge>
                      {item.isPreMatch && <Badge variant="warning">Pre-Match</Badge>}
                    </div>
                    <p className="text-sm font-medium text-[#F4F5F7] mt-0.5">
                      {item.title}
                    </p>
                  </div>
                  {item.isRecoveryDay ? (
                    <Badge variant="default" className="shrink-0">Recovery</Badge>
                  ) : (
                    <Button
                      size="sm"
                      variant="secondary"
                      className="shrink-0"
                      onClick={() => void handleQuickStart(item.id, item.sessionId)}
                    >
                      Open
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-[#F4F5F7]">Recent Sessions</h2>
            <button
              type="button"
              onClick={() => navigate('/history')}
              className="text-xs font-semibold text-[#C4F82A] hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              All History <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="space-y-2.5">
            {recentSessions.map((sess) => (
              <button
                key={sess.id}
                type="button"
                onClick={() => navigate(`/session/${sess.id}`)}
                className="w-full text-left flex items-center justify-between gap-3 rounded-lg border border-[#262A32] bg-[#0D0E10] px-3.5 py-3 hover:border-[#C4F82A]/40 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="h-8 w-8 rounded-lg bg-[#1C1F25] border border-[#262A32] flex items-center justify-center shrink-0">
                    <Dumbbell className="h-4 w-4 text-[#C4F82A]" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#F4F5F7]">{sess.title}</p>
                    <p className="text-xs text-[#9CA3AF] tabular-nums">
                      {phaseByWeek.get(sess.weekNumber) ?? 'Training Phase'} · {formatMicrocycleLabel(sess.weekNumber)} · {sess.sessionDate}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {sess.status === 'completed' ? (
                    <Badge variant="success">
                      <CheckCircle2 className="h-3 w-3" />
                      Done
                    </Badge>
                  ) : (
                    <Badge variant="accent">Active</Badge>
                  )}
                </div>
              </button>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
};
