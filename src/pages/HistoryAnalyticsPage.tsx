import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  formatLocalDateISO,
  formatMicrocycleLabel,
  getWeekdayNameFromISO,
  groupSessionsByCalendarWeek,
  resolveMicrocyclePhaseMap,
  sortScheduledChronologically,
} from '../utils/calendarDate';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowUpRight,
  Award,
  CalendarDays,
  CheckCircle2,
  Download,
  Dumbbell,
  History,
  LayoutGrid,
  PieChart as PieChartIcon,
  RotateCcw,
  TrendingUp,
} from 'lucide-react';
import { useCloudStore } from '../services/cloudStore';
import { completeSession, reopenSession } from '../services/workoutRepository';
import { useUndoToast } from '../components/ui/UndoProvider';
import { ReopenSessionDialog } from '../components/workout/ReopenSessionDialog';
import {
  computeCalendarWeekActivity,
  computeDashboardMetrics,
  computeExerciseAnalytics,
  computeMicrocycleAnalyticsSeries,
  computeMuscleGroupDistribution,
  computePhaseAnalyticsSeries,
  computeSetVolumeKg,
  exportWorkoutsToCSV,
} from '../services/analyticsService';
import { Badge, Button, Card, PageHeader } from '../components/ui/primitives';

const CHART_COLORS = ['#C4F82A', '#38BDF8', '#22C55E', '#F59E0B', '#A78BFA', '#F472B6', '#FB7185'];

type AnalyticsTab = 'overview' | 'progression' | 'muscles' | 'calendar' | 'archive';

export const HistoryAnalyticsPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState<AnalyticsTab>('overview');
  const [selectedExercise, setSelectedExercise] = useState<string>('Lat Pulldown (Wide Grip)');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [phaseFilter, setPhaseFilter] = useState<string>('All');
  const [microcycleFilter, setMicrocycleFilter] = useState<string>('All');
  const [sortOrder, setSortOrder] = useState<'newest' | 'oldest'>('newest');
  const [reopenTarget, setReopenTarget] = useState<{ id: string; title: string; sessionDate: string } | null>(null);
  const [reopenLoading, setReopenLoading] = useState(false);
  const { showToast } = useUndoToast();

  useEffect(() => {
    const qEx = searchParams.get('exercise');
    if (qEx) {
      setSelectedExercise(qEx);
      setActiveTab('progression');
    }
  }, [searchParams]);

  const {
    workoutWeeks,
    workoutSessions,
    exerciseLogs: logs,
    setRecords: sets,
    scheduledWorkouts,
    exerciseLibrary: library,
  } = useCloudStore();
  const phaseByWeek = useMemo(() => resolveMicrocyclePhaseMap(workoutWeeks), [workoutWeeks]);
  const phaseOptions = useMemo(
    () => Array.from(new Set(Array.from(phaseByWeek.values()))),
    [phaseByWeek]
  );
  const microcycleOptions = useMemo(
    () =>
      Array.from(
        new Set([
          ...workoutWeeks.map((w) => w.weekNumber),
          ...workoutSessions.map((s) => s.weekNumber),
        ])
      ).sort((a, b) => a - b),
    [workoutWeeks, workoutSessions]
  );
  const sessions = useMemo(
    () => [...workoutSessions].sort((a, b) => a.sessionDate.localeCompare(b.sessionDate)),
    [workoutSessions]
  );
  const scheduled = useMemo(
    () => sortScheduledChronologically(scheduledWorkouts),
    [scheduledWorkouts]
  );

  const allExerciseNames = useMemo(() => {
    const set = new Set<string>();
    for (const l of logs ?? []) set.add(l.exerciseName);
    for (const ex of library ?? []) set.add(ex.name);
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [logs, library]);

  const filteredSessions = useMemo(() => {
    if (!sessions) return [];
    return sessions.filter((s) => {
      if (dateFrom && s.sessionDate < dateFrom) return false;
      if (dateTo && s.sessionDate > dateTo) return false;
      if (categoryFilter !== 'All' && s.templateCode !== categoryFilter) return false;
      if (phaseFilter !== 'All' && (phaseByWeek.get(s.weekNumber) ?? 'Unassigned Phase') !== phaseFilter) {
        return false;
      }
      if (microcycleFilter !== 'All' && String(s.weekNumber) !== microcycleFilter) return false;
      return true;
    });
  }, [sessions, dateFrom, dateTo, categoryFilter, phaseFilter, microcycleFilter, phaseByWeek]);

  const filteredLogs = useMemo(() => {
    if (!logs) return [];
    const sessIds = new Set(filteredSessions.map((s) => s.id));
    return logs.filter((l) => sessIds.has(l.sessionId));
  }, [logs, filteredSessions]);

  const filteredSets = useMemo(() => {
    if (!sets) return [];
    const sessIds = new Set(filteredSessions.map((s) => s.id));
    return sets.filter((sr) => sessIds.has(sr.sessionId));
  }, [sets, filteredSessions]);

  const overview = useMemo(
    () =>
      sessions && logs && sets && scheduled
        ? computeDashboardMetrics(filteredSessions, filteredLogs, filteredSets, scheduled)
        : null,
    [filteredSessions, filteredLogs, filteredSets, scheduled, sessions, logs, sets]
  );

  const exerciseAnalytics = useMemo(
    () =>
      sessions && logs && sets
        ? computeExerciseAnalytics(selectedExercise, filteredSessions, filteredLogs, filteredSets, dateFrom, dateTo)
        : {
            points: [],
            records: {
              maxWeightKg: null,
              maxRepsAtMaxWeight: null,
              maxSessionVolumeKg: null,
              totalCompletedSets: 0,
              totalRecordedReps: 0,
            },
          },
    [selectedExercise, filteredSessions, filteredLogs, filteredSets, dateFrom, dateTo, sessions, logs, sets]
  );

  const microcycleSeries = useMemo(
    () =>
      scheduled && sessions && logs && sets
        ? computeMicrocycleAnalyticsSeries(
            scheduled,
            filteredSessions,
            filteredLogs,
            filteredSets,
            workoutWeeks
          )
        : [],
    [scheduled, filteredSessions, filteredLogs, filteredSets, workoutWeeks, sessions, logs, sets]
  );

  const phaseSeries = useMemo(
    () =>
      scheduled && sessions && logs && sets
        ? computePhaseAnalyticsSeries(
            scheduled,
            filteredSessions,
            filteredLogs,
            filteredSets,
            workoutWeeks
          )
        : [],
    [scheduled, filteredSessions, filteredLogs, filteredSets, workoutWeeks, sessions, logs, sets]
  );

  const calendarWeekActivity = useMemo(
    () =>
      scheduled && sessions && logs && sets
        ? computeCalendarWeekActivity(scheduled, filteredSessions, filteredLogs, filteredSets)
        : [],
    [scheduled, filteredSessions, filteredLogs, filteredSets, sessions, logs, sets]
  );

  const calendarGroups = useMemo(() => groupSessionsByCalendarWeek(scheduled), [scheduled]);

  const muscleDist = useMemo(
    () => computeMuscleGroupDistribution(filteredLogs, filteredSets),
    [filteredLogs, filteredSets]
  );

  // Per-session performance summaries for Session Archive cards
  const sessionSummaries = useMemo(() => {
    const map = new Map<string, { exercisesDone: number; totalExercises: number; completedSets: number; volumeKg: number }>();
    const logById = new Map(filteredLogs.map((l) => [l.id, l]));

    for (const s of filteredSessions) {
      map.set(s.id, { exercisesDone: 0, totalExercises: 0, completedSets: 0, volumeKg: 0 });
    }
    for (const l of filteredLogs) {
      const entry = map.get(l.sessionId);
      if (!entry) continue;
      entry.totalExercises += 1;
      if (l.completed) entry.exercisesDone += 1;
    }
    for (const sr of filteredSets) {
      if (!sr.isCompleted || sr.status === 'skipped') continue;
      const entry = map.get(sr.sessionId);
      const log = logById.get(sr.exerciseLogId);
      if (!entry) continue;
      entry.completedSets += 1;
      if (log) entry.volumeKg += computeSetVolumeKg(sr, log);
    }
    return map;
  }, [filteredSessions, filteredLogs, filteredSets]);

  const handleExportCsv = () => {
    if (!sessions || !logs || !sets) return;
    const csv = exportWorkoutsToCSV(filteredSessions, filteredLogs, filteredSets, workoutWeeks);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `stryde-workouts-${formatLocalDateISO()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!sessions || !logs || !sets || !scheduled) {
    return <div className="py-12 text-center text-sm text-[#9CA3AF]">Loading analytics…</div>;
  }

  const sortedArchive = [...filteredSessions].sort((a, b) =>
    sortOrder === 'newest'
      ? b.sessionDate.localeCompare(a.sessionDate)
      : a.sessionDate.localeCompare(b.sessionDate)
  );

  return (
    <div className="space-y-6 min-w-0">
      <PageHeader
        eyebrow="Performance Intelligence"
        title="Analytics & History"
        subtitle="Calculated strictly from completed working sets and recorded sessions."
        actions={
          <Button variant="secondary" size="sm" onClick={handleExportCsv}>
            <Download className="h-4 w-4" />
            <span>Export CSV</span>
          </Button>
        }
      />

      {/* Subview Navigation + Filters */}
      <div className="space-y-3">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {(
            [
              ['overview', 'Overview', LayoutGrid],
              ['progression', 'Progression', TrendingUp],
              ['muscles', 'Muscle Groups', PieChartIcon],
              ['calendar', 'Calendar', CalendarDays],
              ['archive', 'History', History],
            ] as const
          ).map(([key, label, Icon]) => (
            <button
              key={key}
              type="button"
              onClick={() => setActiveTab(key)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold border transition-colors shrink-0 whitespace-nowrap cursor-pointer ${
                activeTab === key
                  ? 'bg-[#C4F82A] text-[#0D0E10] border-[#C4F82A]'
                  : 'bg-[#15171B] text-[#9CA3AF] border-[#262A32] hover:text-[#F4F5F7]'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2 text-xs">
          <select
            aria-label="Filter by workout split"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="w-full rounded-lg border border-[#262A32] bg-[#15171B] px-3 py-2 text-[#F4F5F7]"
          >
            <option value="All">All Splits ({sessions.length} sessions)</option>
            <option value="W1">W1: Chest & Back</option>
            <option value="W2">W2: Shoulders & Arms</option>
            <option value="W3">W3: Legs & Core</option>
            <option value="CUSTOM">Custom</option>
          </select>
          <select
            aria-label="Filter by training phase"
            value={phaseFilter}
            onChange={(e) => setPhaseFilter(e.target.value)}
            className="w-full rounded-lg border border-[#262A32] bg-[#15171B] px-3 py-2 text-[#F4F5F7]"
          >
            <option value="All">All Training Phases</option>
            {phaseOptions.map((ph) => (
              <option key={ph} value={ph}>
                {ph}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by microcycle"
            value={microcycleFilter}
            onChange={(e) => setMicrocycleFilter(e.target.value)}
            className="w-full rounded-lg border border-[#262A32] bg-[#15171B] px-3 py-2 text-[#F4F5F7]"
          >
            <option value="All">All Microcycles</option>
            {microcycleOptions.map((wk) => (
              <option key={wk} value={String(wk)}>
                {formatMicrocycleLabel(wk)}
              </option>
            ))}
          </select>
          <input
            type="date"
            aria-label="Filter from date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="w-full rounded-lg border border-[#262A32] bg-[#15171B] px-3 py-2 text-[#F4F5F7] tabular-nums"
          />
          <input
            type="date"
            aria-label="Filter to date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="w-full rounded-lg border border-[#262A32] bg-[#15171B] px-3 py-2 text-[#F4F5F7] tabular-nums"
          />
        </div>
      </div>

      {/* Overview Metric Cards */}
      {overview && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Card className="p-4">
            <p className="text-[11px] uppercase tracking-wider text-[#9CA3AF]">Completed Sessions</p>
            <p className="text-2xl font-bold font-display tabular-nums text-[#F4F5F7] mt-1">
              {overview.completedSessionsCount}
            </p>
            <p className="text-[11px] text-[#9CA3AF] mt-0.5 tabular-nums">
              of {filteredSessions.length} logged
            </p>
          </Card>
          <Card className="p-4">
            <p className="text-[11px] uppercase tracking-wider text-[#9CA3AF]">Working Sets</p>
            <p className="text-2xl font-bold font-display tabular-nums text-[#C4F82A] mt-1">
              {overview.totalWorkingSets}
            </p>
            <p className="text-[11px] text-[#9CA3AF] mt-0.5 tabular-nums">
              {overview.totalRecordedReps.toLocaleString()} total reps
            </p>
          </Card>
          <Card className="p-4">
            <p className="text-[11px] uppercase tracking-wider text-[#9CA3AF]">Weighted Volume</p>
            <p className="text-2xl font-bold font-display tabular-nums text-[#F4F5F7] mt-1">
              {overview.totalVolumeKg.toLocaleString()} kg
            </p>
            <p className="text-[11px] text-[#9CA3AF] mt-0.5">Excl. warm-ups</p>
          </Card>
          <Card className="p-4">
            <p className="text-[11px] uppercase tracking-wider text-[#9CA3AF]">Consistency</p>
            <p className="text-2xl font-bold font-display tabular-nums text-[#22C55E] mt-1">
              {overview.overallConsistencyPct}%
            </p>
            <p className="text-[11px] text-[#9CA3AF] mt-0.5 tabular-nums">
              {overview.currentStreak} workout streak
            </p>
          </Card>
        </div>
      )}

      {/* TAB 1: OVERVIEW (Volume, Microcycles, Phases & Calendar Weeks) */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card className="p-4 sm:p-5 space-y-3 min-w-0">
              <div>
                <h2 className="text-base font-semibold text-[#F4F5F7]">Volume by Microcycle</h2>
                <p className="text-xs text-[#9CA3AF] mt-0.5">
                  Volume = Working Weight × Reps per training microcycle (weighted working sets only).
                </p>
              </div>
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={microcycleSeries} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                    <CartesianGrid stroke="#262A32" strokeDasharray="3 3" />
                    <XAxis dataKey="week" stroke="#9CA3AF" fontSize={11} />
                    <YAxis stroke="#9CA3AF" fontSize={11} width={52} tickFormatter={(v) => `${v}kg`} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#15171B',
                        borderColor: '#262A32',
                        borderRadius: '0.5rem',
                        fontSize: '12px',
                        color: '#F4F5F7',
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="volumeKg"
                      name="Volume (kg)"
                      stroke="#C4F82A"
                      fill="#C4F82A"
                      fillOpacity={0.18}
                      strokeWidth={2}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <Card className="p-4 sm:p-5 space-y-3 min-w-0">
              <div>
                <h2 className="text-base font-semibold text-[#F4F5F7]">Working Sets by Microcycle</h2>
                <p className="text-xs text-[#9CA3AF] mt-0.5">Completed vs. skipped working sets per microcycle.</p>
              </div>
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={microcycleSeries} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
                    <CartesianGrid stroke="#262A32" strokeDasharray="3 3" />
                    <XAxis dataKey="week" stroke="#9CA3AF" fontSize={11} />
                    <YAxis stroke="#9CA3AF" fontSize={11} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#15171B',
                        borderColor: '#262A32',
                        borderRadius: '0.5rem',
                        fontSize: '12px',
                        color: '#F4F5F7',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '11px' }} />
                    <Bar dataKey="completedSets" name="Completed Sets" stackId="sets" fill="#C4F82A" />
                    <Bar dataKey="skippedSets" name="Skipped Sets" stackId="sets" fill="#EF4444" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card className="p-4 sm:p-5 space-y-3">
              <div>
                <h2 className="text-base font-semibold text-[#F4F5F7]">Phase Progress</h2>
                <p className="text-xs text-[#9CA3AF] mt-0.5">
                  Completion and volume aggregated by Training Phase.
                </p>
              </div>
              <div className="space-y-2.5">
                {phaseSeries.map((ph) => (
                  <div
                    key={ph.phaseName}
                    className="rounded-lg border border-[#262A32] bg-[#0D0E10] px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-[#F4F5F7]">{ph.phaseName}</p>
                      <p className="text-[#9CA3AF] tabular-nums">
                        {ph.microcycleCount} microcycle(s) · {ph.completedWorkouts}/{ph.totalWorkouts} sessions
                      </p>
                    </div>
                    <div className="text-right shrink-0 tabular-nums">
                      <p className="font-bold text-[#C4F82A]">{ph.completionPct}%</p>
                      <p className="text-[#9CA3AF]">{ph.volumeKg.toLocaleString()} kg</p>
                    </div>
                  </div>
                ))}
              </div>
            </Card>

            <Card className="p-4 sm:p-5 space-y-3">
              <div>
                <h2 className="text-base font-semibold text-[#F4F5F7]">Calendar Week Activity</h2>
                <p className="text-xs text-[#9CA3AF] mt-0.5">
                  Actual Monday–Sunday calendar weeks derived strictly from session dates.
                </p>
              </div>
              <div className="space-y-2.5">
                {calendarWeekActivity.map((cw) => (
                  <div
                    key={cw.label}
                    className="rounded-lg border border-[#262A32] bg-[#0D0E10] px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-[#F4F5F7] tabular-nums">{cw.label}</p>
                      <p className="text-[#9CA3AF] tabular-nums">
                        {cw.completedWorkouts}/{cw.scheduledWorkouts} workouts · {cw.completedSets} sets
                      </p>
                    </div>
                    <span className="font-semibold text-[#F4F5F7] tabular-nums shrink-0">
                      {cw.volumeKg.toLocaleString()} kg
                    </span>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        </div>
      )}

      {/* TAB 2: EXERCISE PROGRESSION */}
      {activeTab === 'progression' && (
        <Card className="p-4 sm:p-5 space-y-4 min-w-0">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-[#C4F82A] shrink-0" />
              <h2 className="text-base font-semibold text-[#F4F5F7]">
                Exercise Progression & Estimated 1RM
              </h2>
            </div>
            <select
              aria-label="Select exercise to analyze"
              value={selectedExercise}
              onChange={(e) => setSelectedExercise(e.target.value)}
              className="w-full sm:w-auto rounded-lg border border-[#262A32] bg-[#0D0E10] px-3 py-2 text-xs font-medium text-[#F4F5F7]"
            >
              {allExerciseNames.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-lg border border-[#262A32] bg-[#0D0E10] p-3">
              <p className="text-[11px] text-[#9CA3AF] flex items-center gap-1">
                <Award className="h-3 w-3 text-[#C4F82A]" /> Max Working Wt
              </p>
              <p className="text-lg font-bold tabular-nums text-[#F4F5F7] mt-0.5">
                {exerciseAnalytics.records.maxWeightKg !== null
                  ? `${exerciseAnalytics.records.maxWeightKg} kg`
                  : '—'}
              </p>
            </div>
            <div className="rounded-lg border border-[#262A32] bg-[#0D0E10] p-3">
              <p className="text-[11px] text-[#9CA3AF]">Best Session Volume</p>
              <p className="text-lg font-bold tabular-nums text-[#C4F82A] mt-0.5">
                {exerciseAnalytics.records.maxSessionVolumeKg !== null
                  ? `${exerciseAnalytics.records.maxSessionVolumeKg} kg`
                  : '—'}
              </p>
            </div>
            <div className="rounded-lg border border-[#262A32] bg-[#0D0E10] p-3">
              <p className="text-[11px] text-[#9CA3AF]">Completed Sets</p>
              <p className="text-lg font-bold tabular-nums text-[#F4F5F7] mt-0.5">
                {exerciseAnalytics.records.totalCompletedSets}
              </p>
            </div>
            <div className="rounded-lg border border-[#262A32] bg-[#0D0E10] p-3">
              <p className="text-[11px] text-[#9CA3AF]">Total Recorded Reps</p>
              <p className="text-lg font-bold tabular-nums text-[#38BDF8] mt-0.5">
                {exerciseAnalytics.records.totalRecordedReps}
              </p>
            </div>
          </div>

          {exerciseAnalytics.points.length === 0 ? (
            <p className="text-sm text-[#9CA3AF] py-8 text-center">
              No completed records for {selectedExercise} in this filter range.
            </p>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={exerciseAnalytics.points} margin={{ top: 10, right: 12, left: -10, bottom: 0 }}>
                  <CartesianGrid stroke="#262A32" strokeDasharray="3 3" />
                  <XAxis dataKey="date" stroke="#9CA3AF" fontSize={11} />
                  <YAxis yAxisId="wt" stroke="#C4F82A" fontSize={11} tickFormatter={(v) => `${v}kg`} />
                  <YAxis yAxisId="reps" orientation="right" stroke="#38BDF8" fontSize={11} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#15171B',
                      borderColor: '#262A32',
                      borderRadius: '0.5rem',
                      fontSize: '12px',
                      color: '#F4F5F7',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Line
                    yAxisId="wt"
                    type="monotone"
                    dataKey="workingWeightKg"
                    name="Working Weight (kg)"
                    stroke="#C4F82A"
                    strokeWidth={2.5}
                    dot={{ r: 4, fill: '#C4F82A' }}
                  />
                  <Line
                    yAxisId="wt"
                    type="monotone"
                    dataKey="est1RM"
                    name="Est. 1RM (kg)"
                    stroke="#22C55E"
                    strokeWidth={1.8}
                    strokeDasharray="4 4"
                    dot={{ r: 3, fill: '#22C55E' }}
                  />
                  <Line
                    yAxisId="reps"
                    type="monotone"
                    dataKey="totalReps"
                    name="Total Reps"
                    stroke="#38BDF8"
                    strokeWidth={2}
                    dot={{ r: 3.5, fill: '#38BDF8' }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>
      )}

      {/* TAB 3: MUSCLE GROUPS */}
      {activeTab === 'muscles' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card className="p-4 sm:p-5 space-y-3 min-w-0">
            <div>
              <h2 className="text-base font-semibold text-[#F4F5F7]">Muscle Group Set Distribution</h2>
              <p className="text-xs text-[#9CA3AF] mt-0.5">
                Share of completed working sets across muscle groups.
              </p>
            </div>
            {muscleDist.length < 2 ? (
              <p className="text-sm text-[#9CA3AF] py-10 text-center">
                Log exercises across multiple muscle groups to view proportional distribution.
              </p>
            ) : (
              <div className="space-y-4">
                <div className="h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={muscleDist}
                        dataKey="completedSets"
                        nameKey="category"
                        cx="50%"
                        cy="50%"
                        innerRadius={48}
                        outerRadius={78}
                        paddingAngle={3}
                      >
                        {muscleDist.map((entry, idx) => (
                          <Cell key={entry.category} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip
                        formatter={(value, _name, item) => {
                          const pct = item?.payload?.percentage ?? 0;
                          return [`${value} sets (${pct}%)`, item?.payload?.category ?? 'Category'];
                        }}
                        contentStyle={{
                          backgroundColor: '#15171B',
                          borderColor: '#262A32',
                          borderRadius: '0.5rem',
                          fontSize: '12px',
                          color: '#F4F5F7',
                        }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>

                {/* Clear Percentage + Absolute Breakdown Legend */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
                  {muscleDist.map((entry, idx) => (
                    <div
                      key={entry.category}
                      className="flex items-center justify-between gap-2 rounded-lg border border-[#262A32] bg-[#0D0E10] px-2.5 py-1.5"
                    >
                      <span className="inline-flex items-center gap-2 min-w-0">
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
                        />
                        <span className="text-[#F4F5F7] font-medium truncate">{entry.category}</span>
                      </span>
                      <span className="tabular-nums text-[#9CA3AF] shrink-0">
                        <strong className="text-[#C4F82A]">{entry.percentage}%</strong> · {entry.completedSets} sets
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </Card>

          <Card className="p-4 sm:p-5 space-y-3 min-w-0">
            <div>
              <h2 className="text-base font-semibold text-[#F4F5F7]">Muscle Group Working Volume</h2>
              <p className="text-xs text-[#9CA3AF] mt-0.5">Ranked horizontal comparison (kg).</p>
            </div>
            {muscleDist.length === 0 ? (
              <p className="text-sm text-[#9CA3AF] py-10 text-center">No weighted volume recorded yet.</p>
            ) : (
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={muscleDist}
                    layout="vertical"
                    margin={{ top: 5, right: 20, left: 10, bottom: 5 }}
                  >
                    <CartesianGrid stroke="#262A32" strokeDasharray="3 3" />
                    <XAxis type="number" stroke="#9CA3AF" fontSize={11} tickFormatter={(v) => `${v}kg`} />
                    <YAxis type="category" dataKey="category" stroke="#F4F5F7" fontSize={11} width={78} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#15171B',
                        borderColor: '#262A32',
                        borderRadius: '0.5rem',
                        fontSize: '12px',
                        color: '#F4F5F7',
                      }}
                    />
                    <Bar dataKey="volumeKg" name="Volume (kg)" fill="#38BDF8" radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </Card>
        </div>
      )}

      {/* TAB 4: CALENDAR */}
      {activeTab === 'calendar' && (
        <Card className="p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-[#F4F5F7]">Training Consistency Calendar</h2>
              <p className="text-xs text-[#9CA3AF]">
                Scheduled workouts, completed sessions, skipped days, and recovery days (recovery days are never penalised).
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <Badge variant="success">Completed</Badge>
              <Badge variant="accent">In Progress</Badge>
              <Badge variant="info">Pending</Badge>
              <Badge variant="danger">Skipped</Badge>
              <Badge variant="default">Recovery</Badge>
            </div>
          </div>

          {calendarGroups.length === 0 ? (
            <p className="text-sm text-[#9CA3AF]">No scheduled sessions recorded.</p>
          ) : (
            <div className="space-y-5">
              {calendarGroups.map((group) => (
                <div key={`${group.startDate}-${group.endDate}`} className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#262A32] pb-1.5">
                    <span className="text-xs font-semibold text-[#F4F5F7] tabular-nums">
                      Calendar Week: {group.startDate} – {group.endDate}
                    </span>
                    <span className="text-[11px] text-[#9CA3AF] tabular-nums">
                      {group.sessions.length} session{group.sessions.length === 1 ? '' : 's'}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    {group.sessions.map((item) => (
                      <div
                        key={item.id}
                        onClick={() => {
                          if (item.sessionId) navigate(`/session/${item.sessionId}`);
                        }}
                        className={`rounded-lg border p-3.5 space-y-2 transition-colors ${
                          item.sessionId ? 'cursor-pointer hover:border-[#C4F82A]/50' : ''
                        } ${
                          item.status === 'completed'
                            ? 'border-[#22C55E]/40 bg-[#22C55E]/5'
                            : item.status === 'skipped'
                            ? 'border-[#EF4444]/40 bg-[#EF4444]/5'
                            : item.status === 'recovery'
                            ? 'border-[#262A32] bg-[#0D0E10] opacity-80'
                            : 'border-[#262A32] bg-[#0D0E10]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-[#F4F5F7] tabular-nums">{item.scheduledDate}</span>
                          <span className="text-[#9CA3AF]">
                            M{item.weekNumber} · {getWeekdayNameFromISO(item.scheduledDate).slice(0, 3)}
                          </span>
                        </div>
                        <p className="text-sm font-medium text-[#F4F5F7]">{item.title}</p>
                        <Badge
                          variant={
                            item.status === 'completed'
                              ? 'success'
                              : item.status === 'skipped'
                              ? 'danger'
                              : item.status === 'in_progress'
                              ? 'accent'
                              : item.status === 'recovery'
                              ? 'default'
                              : 'info'
                          }
                        >
                          {item.status}
                        </Badge>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* TAB 5: REDESIGNED SESSION ARCHIVE */}
      {activeTab === 'archive' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-[#F4F5F7]">
              Session History ({sortedArchive.length})
            </h2>
            <select
              aria-label="Sort sessions"
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value as 'newest' | 'oldest')}
              className="rounded-lg border border-[#262A32] bg-[#15171B] px-3 py-1.5 text-xs text-[#F4F5F7]"
            >
              <option value="newest">Newest First</option>
              <option value="oldest">Oldest First</option>
            </select>
          </div>

          {sortedArchive.length === 0 ? (
            <Card className="p-8 text-center text-sm text-[#9CA3AF]">
              No sessions match the selected filters.
            </Card>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {sortedArchive.map((s) => {
                const summary = sessionSummaries.get(s.id);
                return (
                  <Card
                    key={s.id}
                    className="p-4 flex flex-col justify-between gap-3 hover:border-[#C4F82A]/40 transition-colors"
                  >
                    <div className="space-y-2 min-w-0">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <div className="h-8 w-8 rounded-lg bg-[#1C1F25] border border-[#262A32] flex items-center justify-center shrink-0 mt-0.5">
                            <Dumbbell className="h-4 w-4 text-[#C4F82A]" />
                          </div>
                          <div className="min-w-0">
                            <h3 className="text-base font-semibold text-[#F4F5F7] leading-snug">
                              {s.title}
                            </h3>
                            <p className="text-xs text-[#9CA3AF] mt-0.5">
                              <span className="tabular-nums text-[#F4F5F7] font-medium">{s.sessionDate}</span>
                              {' · '}
                              {phaseByWeek.get(s.weekNumber) ?? 'Training Phase'}
                              {' · '}
                              {formatMicrocycleLabel(s.weekNumber)}
                            </p>
                          </div>
                        </div>

                        <Badge
                          variant={s.status === 'completed' ? 'success' : 'accent'}
                          className="shrink-0 whitespace-nowrap"
                        >
                          <CheckCircle2 className="h-3 w-3" />
                          {s.status === 'completed' ? 'Completed' : 'In Progress'}
                        </Badge>
                      </div>

                      {summary && (
                        <p className="text-xs text-[#9CA3AF] tabular-nums pl-10">
                          {summary.exercisesDone}/{summary.totalExercises} exercises · {summary.completedSets} sets
                          {summary.volumeKg > 0 ? ` · ${summary.volumeKg.toLocaleString()} kg volume` : ''}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#262A32]">
                      {s.status === 'completed' ? (
                        <button
                          type="button"
                          onClick={() => setReopenTarget({ id: s.id, title: s.title, sessionDate: s.sessionDate })}
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#9CA3AF] hover:text-[#F4F5F7] cursor-pointer"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          <span>Reopen</span>
                        </button>
                      ) : (
                        <span />
                      )}
                      <button
                        type="button"
                        onClick={() => navigate(`/session/${s.id}`)}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#C4F82A] hover:underline cursor-pointer"
                      >
                        <span>Inspect Session</span>
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      )}
      {reopenTarget && (
        <ReopenSessionDialog
          open={Boolean(reopenTarget)}
          sessionTitle={reopenTarget.title}
          sessionDate={reopenTarget.sessionDate}
          loading={reopenLoading}
          onCancel={() => setReopenTarget(null)}
          onConfirm={async (destination) => {
            setReopenLoading(true);
            try {
              const targetId = reopenTarget.id;
              await reopenSession(targetId, destination);
              setReopenTarget(null);
              showToast({
                message: `Session reopened as ${destination === 'in_progress' ? 'In Progress' : 'Pending'}.`,
                onUndo: async () => {
                  await completeSession(targetId);
                },
              });
            } finally {
              setReopenLoading(false);
            }
          }}
        />
      )}
    </div>
  );
};
