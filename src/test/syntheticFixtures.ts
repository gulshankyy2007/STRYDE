import {
  detectSetReviewFlag,
  getExerciseMeta,
  parseNumericReps,
  STANDARD_WEEKLY_SCHEDULE,
} from '../data/workbookSeed';
import type {
  ExerciseLog,
  LibraryExercise,
  ProgrammeTemplate,
  ScheduledWorkout,
  SessionNote,
  SetRecord,
  User,
  WorkoutPlan,
  WorkoutSession,
  WorkoutTemplate,
  WorkoutWeek,
} from '../types/workout';

export const SYNTHETIC_USER_ID = 'user-athlete-demo';

export const SYNTHETIC_USER: User = {
  id: SYNTHETIC_USER_ID,
  name: 'Demo Athlete',
  email: 'athlete.demo@stryde.test',
  role: 'athlete',
  createdAt: '2026-11-24T06:00:00.000Z',
};

export const SYNTHETIC_PLAN: WorkoutPlan = {
  id: 'plan-6day-athletic',
  userId: SYNTHETIC_USER_ID,
  name: '6-Day Athletic Split (Test Fixture)',
  subtitle: 'Synthetic 6-day training schedule for automated testing.',
  splitFormat: '6-Day Upper/Lower Split',
  targetIntensity: 'RIR 1-2',
  overloadSystem: 'Double Progression (+1-2 kg)',
  volumeManagement: 'Pre-match lower-body volume reduction',
  primaryRecovery: 'Sunday Full Recovery',
  rules: [
    { id: 'rule-1', ruleNumber: '1', principle: 'RIR 1-2', protocol: 'Leave 1-2 reps in reserve.', targetThreshold: 'RIR 1-2', coachingContext: 'Hypertrophy' },
    { id: 'rule-2', ruleNumber: '2', principle: 'Double Progression', protocol: 'Add weight once top rep range is met.', targetThreshold: '+1-2 kg', coachingContext: 'Progression' },
    { id: 'rule-3', ruleNumber: '3', principle: 'Pre-Match', protocol: 'Reduce heavy leg compound volume on Saturday.', targetThreshold: '2 sets', coachingContext: 'Recovery' },
    { id: 'rule-4', ruleNumber: '4', principle: 'Warm-Up', protocol: 'Perform ramp-up sets before working load.', targetThreshold: '50% / 75%', coachingContext: 'Safety' },
  ],
  weeklySchedule: STANDARD_WEEKLY_SCHEDULE.map((d) => ({
    ...d,
    targetVolume: d.isRecovery ? '0' : '23 sets',
    recoveryInterval: d.isRecovery ? 'Full Day' : '60-90 sec',
  })),
  createdAt: '2026-11-24T06:00:00.000Z',
  updatedAt: '2026-11-24T06:00:00.000Z',
};

const TEMPLATE_EXERCISES: Record<'W1' | 'W2' | 'W3', Array<{ id: string; name: string; sets: number; reps: string; rest: string }>> = {
  W1: [
    { id: 'ex-w1-1', name: 'Dumbbell Bench Press', sets: 4, reps: '8-10', rest: '90 sec' },
    { id: 'ex-w1-2', name: 'Lat Pulldown (Wide Grip)', sets: 4, reps: '10-12', rest: '90 sec' },
    { id: 'ex-w1-3', name: 'Incline Chest Press', sets: 3, reps: '10-12', rest: '60 sec' },
    { id: 'ex-w1-4', name: 'Seated Cable Row', sets: 3, reps: '10-12', rest: '60 sec' },
    { id: 'ex-w1-5', name: 'Cable Fly', sets: 3, reps: '12-15', rest: '60 sec' },
    { id: 'ex-w1-6', name: 'Face Pulls', sets: 3, reps: '12-15', rest: '60 sec' },
    { id: 'ex-w1-7', name: 'Hanging Knee Raises Oblique', sets: 3, reps: '12-15', rest: '60 sec' },
  ],
  W2: [
    { id: 'ex-w2-1', name: 'Dumbbell Shoulder Press', sets: 4, reps: '8-10', rest: '90 sec' },
    { id: 'ex-w2-2', name: 'Dumbbell Standing Lateral Raises', sets: 4, reps: '12-15', rest: '60 sec' },
    { id: 'ex-w2-3', name: 'Rear Delt Fly', sets: 3, reps: '12-15', rest: '60 sec' },
    { id: 'ex-w2-4', name: 'EZ Bar Curl', sets: 3, reps: '10-12', rest: '60 sec' },
    { id: 'ex-w2-5', name: 'Rope Triceps Pushdown', sets: 3, reps: '10-12', rest: '60 sec' },
    { id: 'ex-w2-6', name: 'Dumbbell Preacher Curl', sets: 3, reps: '10-12 / side', rest: '60 sec' },
    { id: 'ex-w2-7', name: 'Overhead Triceps Extension', sets: 3, reps: '10-12', rest: '60 sec' },
  ],
  W3: [
    { id: 'ex-w3-1', name: '45-degree Leg Press Machine', sets: 4, reps: '10-12', rest: '120 sec' },
    { id: 'ex-w3-2', name: 'Dumbbell Romanian Deadlift', sets: 4, reps: '10-12', rest: '90 sec' },
    { id: 'ex-w3-3', name: 'Leg Extension Machine', sets: 3, reps: '12-15', rest: '60 sec' },
    { id: 'ex-w3-4', name: 'Seated / Lying Leg Curl Machine', sets: 3, reps: '12-15', rest: '60 sec' },
    { id: 'ex-w3-5', name: 'Standing or Seated Calf Raises', sets: 3, reps: '15-20', rest: '60 sec' },
    { id: 'ex-w3-6', name: 'Ab Wheel Rollouts', sets: 3, reps: '10-12', rest: '60 sec' },
    { id: 'ex-w3-7', name: 'Plank Hold', sets: 3, reps: '45 sec', rest: '60 sec' },
  ],
};

export const SYNTHETIC_TEMPLATES: WorkoutTemplate[] = (['W1', 'W2', 'W3'] as const).map((code, idx) => ({
  id: `tpl-${code.toLowerCase()}`,
  planId: SYNTHETIC_PLAN.id,
  code,
  name: `Workout ${idx + 1}`,
  shortName: `W${idx + 1}`,
  subtitle: 'Synthetic Template',
  scheduleLabel: '2x / week',
  assignedDays: [idx + 1, idx + 4],
  exercises: TEMPLATE_EXERCISES[code].map((ex, orderIdx) => ({
    id: ex.id,
    templateId: `tpl-${code.toLowerCase()}`,
    orderIndex: orderIdx + 1,
    name: ex.name,
    targetSets: ex.sets,
    targetSetsDisplay: String(ex.sets),
    targetRepsDisplay: ex.reps,
    targetMinReps: 8,
    targetMaxReps: 12,
    isPerSide: ex.reps.includes('side'),
    isBodyweight: code === 'W3' && orderIdx >= 5,
    restLabel: ex.rest,
    isPreMatchReducible: code === 'W3' && orderIdx < 2,
  })),
}));

const HISTORICAL_SPECS: Array<{
  id: string;
  schedId: string;
  code: 'W1' | 'W2' | 'W3';
  week: number;
  day: number;
  dayName: string;
  date: string;
}> = [
  { id: 'sess-w1-wk1-mon', schedId: 'sched-wk1-mon', code: 'W1', week: 1, day: 1, dayName: 'Monday', date: '2026-12-01' },
  { id: 'sess-w2-wk1-tue', schedId: 'sched-wk1-tue', code: 'W2', week: 1, day: 2, dayName: 'Tuesday', date: '2026-12-02' },
  { id: 'sess-w3-wk1-wed', schedId: 'sched-wk1-wed', code: 'W3', week: 1, day: 3, dayName: 'Wednesday', date: '2026-12-03' },
  { id: 'sess-w1-wk1-thu', schedId: 'sched-wk1-thu', code: 'W1', week: 1, day: 4, dayName: 'Thursday', date: '2026-12-04' },
  { id: 'sess-w2-wk1-fri', schedId: 'sched-wk1-fri', code: 'W2', week: 1, day: 5, dayName: 'Friday', date: '2026-12-05' },
  { id: 'sess-w3-wk1-sat', schedId: 'sched-wk1-sat', code: 'W3', week: 1, day: 6, dayName: 'Saturday', date: '2026-12-06' },
  { id: 'sess-w1-wk2-mon', schedId: 'sched-wk2-mon', code: 'W1', week: 2, day: 1, dayName: 'Monday', date: '2026-12-11' },
  { id: 'sess-w2-wk2-tue', schedId: 'sched-wk2-tue', code: 'W2', week: 2, day: 2, dayName: 'Tuesday', date: '2026-12-12' },
  { id: 'sess-w3-wk2-wed', schedId: 'sched-wk2-wed', code: 'W3', week: 2, day: 3, dayName: 'Wednesday', date: '2026-12-13' },
  { id: 'sess-w1-wk2-thu', schedId: 'sched-wk2-thu', code: 'W1', week: 2, day: 4, dayName: 'Thursday', date: '2026-12-14' },
  { id: 'sess-w2-wk2-fri', schedId: 'sched-wk2-fri', code: 'W2', week: 2, day: 5, dayName: 'Friday', date: '2026-12-15' },
  { id: 'sess-w3-wk2-sat', schedId: 'sched-wk2-sat', code: 'W3', week: 2, day: 6, dayName: 'Saturday', date: '2026-12-16' },
];

export function buildSyntheticSeedData() {
  const now = '2026-12-16T10:00:00.000Z';
  const sessions: WorkoutSession[] = [];
  const exerciseLogs: ExerciseLog[] = [];
  const setRecords: SetRecord[] = [];
  const scheduledWorkouts: ScheduledWorkout[] = [];
  const sessionNotes: SessionNote[] = [];

  for (const spec of HISTORICAL_SPECS) {
    const tpl = SYNTHETIC_TEMPLATES.find((t) => t.code === spec.code)!;
    const prescribedSnapshot = tpl.exercises.map((ex) => {
      const meta = getExerciseMeta(ex.id);
      return {
        exerciseId: ex.id,
        orderIndex: ex.orderIndex,
        name: ex.name,
        category: meta.category,
        measurementType: meta.measurementType,
        targetSets: ex.targetSets,
        targetSetsDisplay: ex.targetSetsDisplay,
        targetRepsDisplay: ex.targetRepsDisplay,
        restLabel: ex.restLabel,
      };
    });

    sessions.push({
      id: spec.id,
      userId: SYNTHETIC_USER_ID,
      scheduledWorkoutId: spec.schedId,
      templateId: tpl.id,
      templateCode: spec.code,
      category: '',
      title: `Workout ${spec.code.slice(1)}: Synthetic`,
      sessionSubtitle: `Week ${spec.week} — ${spec.dayName}`,
      weekNumber: spec.week,
      dayOfWeek: spec.day,
      sessionDate: spec.date,
      status: 'completed',
      isPreMatch: spec.day === 6,
      prescribedSnapshot,
      startedAt: `${spec.date}T07:00:00.000Z`,
      completedAt: `${spec.date}T08:00:00.000Z`,
      updatedAt: now,
      version: 1,
      syncStatus: 'synced',
    });

    scheduledWorkouts.push({
      id: spec.schedId,
      userId: SYNTHETIC_USER_ID,
      planId: SYNTHETIC_PLAN.id,
      weekId: `week-${spec.week}`,
      templateId: tpl.id,
      templateCode: spec.code,
      weekNumber: spec.week,
      dayOfWeek: spec.day,
      dayName: spec.dayName,
      scheduledDate: spec.date,
      title: `Workout ${spec.code.slice(1)}`,
      focusLabel: 'Synthetic focus',
      isRecoveryDay: false,
      isPreMatch: spec.day === 6,
      status: 'completed',
      sessionId: spec.id,
      updatedAt: now,
      version: 1,
    });

    for (const ex of tpl.exercises) {
      const meta = getExerciseMeta(ex.id);
      const logId = `log-${spec.id}-${ex.orderIndex}`;
      const isLat = ex.name === 'Lat Pulldown (Wide Grip)';
      const workingWeightKg = isLat ? 20 : 7.5;
      const warmupWeightKg = isLat ? 7.5 : 5;

      exerciseLogs.push({
        id: logId,
        sessionId: spec.id,
        userId: SYNTHETIC_USER_ID,
        exerciseId: ex.id,
        orderIndex: ex.orderIndex,
        exerciseName: ex.name,
        category: meta.category,
        measurementType: meta.measurementType,
        targetSets: ex.targetSets,
        targetSetsDisplay: ex.targetSetsDisplay,
        targetRepsDisplay: ex.targetRepsDisplay,
        restLabel: ex.restLabel,
        warmupWeightKg,
        workingWeightKg,
        completed: true,
        notes: '',
        nextSessionTarget: '',
        updatedAt: now,
        version: 1,
      });

      for (let s = 1; s <= ex.targetSets; s++) {
        let rawValue = '10';
        if (spec.id === 'sess-w2-wk2-tue' && ex.orderIndex === 6 && (s === 2 || s === 3)) {
          rawValue = '12/10';
        } else if (spec.id === 'sess-w1-wk2-thu' && ex.orderIndex === 7 && s === 3) {
          rawValue = '30secs Tuck Hold';
        }
        const reps = parseNumericReps(rawValue);
        const { needsReview, reviewReason } = detectSetReviewFlag(rawValue);
        setRecords.push({
          id: `set-${logId}-${s}`,
          exerciseLogId: logId,
          sessionId: spec.id,
          userId: SYNTHETIC_USER_ID,
          setNumber: s,
          reps,
          rawValue,
          weightKg: workingWeightKg,
          setType: 'prescribed',
          status: 'completed',
          measurementType: meta.measurementType,
          isCompleted: true,
          needsReview,
          reviewReason,
          updatedAt: now,
        });
      }
    }
  }

  // Add Sunday recovery days for Weeks 1 and 2
  for (const wk of [
    { id: 'sched-wk1-sun', week: 1, date: '2026-12-07' },
    { id: 'sched-wk2-sun', week: 2, date: '2026-12-17' },
  ]) {
    scheduledWorkouts.push({
      id: wk.id,
      userId: SYNTHETIC_USER_ID,
      planId: SYNTHETIC_PLAN.id,
      weekId: `week-${wk.week}`,
      templateId: null,
      templateCode: 'RECOVERY',
      weekNumber: wk.week,
      dayOfWeek: 7,
      dayName: 'Sunday',
      scheduledDate: wk.date,
      title: 'Cricket Match / Full Recovery',
      focusLabel: 'Active Recovery',
      isRecoveryDay: true,
      isPreMatch: false,
      status: 'recovery',
      sessionId: null,
      updatedAt: now,
      version: 1,
    });
  }

  // Week 3 pending schedule
  const wk3Days = [
    { id: 'sched-wk3-mon', day: 1, dayName: 'Monday', code: 'W1' as const, date: '2026-12-21', title: 'Workout 1: Chest & Back', rec: false },
    { id: 'sched-wk3-tue', day: 2, dayName: 'Tuesday', code: 'W2' as const, date: '2026-12-22', title: 'Workout 2: Shoulders & Arms', rec: false },
    { id: 'sched-wk3-wed', day: 3, dayName: 'Wednesday', code: 'W3' as const, date: '2026-12-23', title: 'Workout 3: Legs & Core', rec: false },
    { id: 'sched-wk3-thu', day: 4, dayName: 'Thursday', code: 'W1' as const, date: '2026-12-24', title: 'Workout 1: Chest & Back', rec: false },
    { id: 'sched-wk3-fri', day: 5, dayName: 'Friday', code: 'W2' as const, date: '2026-12-25', title: 'Workout 2: Shoulders & Arms', rec: false },
    { id: 'sched-wk3-sat', day: 6, dayName: 'Saturday', code: 'W3' as const, date: '2026-12-26', title: 'Workout 3: Legs & Core', rec: false },
    { id: 'sched-wk3-sun', day: 7, dayName: 'Sunday', code: 'RECOVERY' as const, date: '2026-12-27', title: 'Cricket Match / Full Recovery', rec: true },
  ];

  for (const d of wk3Days) {
    scheduledWorkouts.push({
      id: d.id,
      userId: SYNTHETIC_USER_ID,
      planId: SYNTHETIC_PLAN.id,
      weekId: 'week-3',
      templateId: d.rec ? null : `tpl-${d.code.toLowerCase()}`,
      templateCode: d.code,
      weekNumber: 3,
      dayOfWeek: d.day,
      dayName: d.dayName,
      scheduledDate: d.date,
      title: d.title,
      focusLabel: 'Synthetic Week 3',
      isRecoveryDay: d.rec,
      isPreMatch: d.day === 6,
      status: d.rec ? 'recovery' : 'pending',
      sessionId: null,
      updatedAt: now,
      version: 1,
    });
  }

  const weeks: WorkoutWeek[] = [
    { id: 'week-1', userId: SYNTHETIC_USER_ID, planId: SYNTHETIC_PLAN.id, weekNumber: 1, name: 'Week 1', phaseName: 'Foundation Block', description: 'Synthetic Week 1', startDate: '2026-12-01', endDate: '2026-12-07', status: 'completed', createdAt: now, updatedAt: now, version: 1 },
    { id: 'week-2', userId: SYNTHETIC_USER_ID, planId: SYNTHETIC_PLAN.id, weekNumber: 2, name: 'Week 2', phaseName: 'Progressive Overload', description: 'Synthetic Week 2', startDate: '2026-12-11', endDate: '2026-12-17', status: 'completed', createdAt: now, updatedAt: now, version: 1 },
    { id: 'week-3', userId: SYNTHETIC_USER_ID, planId: SYNTHETIC_PLAN.id, weekNumber: 3, name: 'Week 3', phaseName: 'Continuation Block', description: 'Synthetic Week 3', startDate: '2026-12-21', endDate: '2026-12-27', status: 'active', createdAt: now, updatedAt: now, version: 1 },
  ];

  const library: LibraryExercise[] = SYNTHETIC_TEMPLATES.flatMap((t) =>
    t.exercises.map((ex) => {
      const meta = getExerciseMeta(ex.id);
      return {
        id: ex.id,
        userId: SYNTHETIC_USER_ID,
        name: ex.name,
        category: meta.category,
        measurementType: meta.measurementType,
        defaultSets: ex.targetSets,
        defaultRepsDisplay: ex.targetRepsDisplay,
        defaultRestLabel: ex.restLabel,
        description: '',
        notes: '',
        isOriginal: true,
        isArchived: false,
        createdAt: now,
        updatedAt: now,
      };
    })
  );

  const programmeTemplates: ProgrammeTemplate[] = [
    {
      id: 'prog-tpl-default',
      userId: SYNTHETIC_USER_ID,
      name: '6-Day Athletic Split',
      description: 'Default synthetic programme template',
      isDefault: true,
      days: [],
      createdAt: now,
      updatedAt: now,
    },
  ];

  return {
    user: SYNTHETIC_USER,
    plan: SYNTHETIC_PLAN,
    templates: SYNTHETIC_TEMPLATES,
    weeks,
    library,
    programmeTemplates,
    scheduledWorkouts,
    sessions,
    exerciseLogs,
    setRecords,
    sessionNotes,
  };
}
