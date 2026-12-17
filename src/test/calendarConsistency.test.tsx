import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import {
  addDaysISO,
  detectScheduleGapsAndDuplicates,
  formatLocalDateISO,
  formatSessionCalendarSubtitle,
  getWeekDateRange,
  getWeekdayNameFromISO,
  getWeekdayNumberFromISO,
  groupSessionsByCalendarWeek,
  resolveWeekPhaseAndTitle,
  sortScheduledChronologically,
} from '../utils/calendarDate';
import { computeExerciseAnalytics } from '../services/analyticsService';
import { cloudStore } from '../services/cloudStore';
import {
  createScheduledSession,
  createWeekFromTemplate,
  duplicateWeek,
} from '../services/programmeRepository';
import { ProgrammePage } from '../pages/ProgrammePage';
import { STANDARD_WEEKLY_SCHEDULE } from '../data/workbookSeed';
import { UndoProvider } from '../components/ui/UndoProvider';
import { seedCloudStoreForTest } from './testSeedHelper';

describe('Calendar Date & Weekday Consistency', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });
  it('1. derives weekday names and ISO numbers strictly from authoritative YYYY-MM-DD dates', () => {
    expect(getWeekdayNameFromISO('2026-12-10')).toBe('Thursday');
    expect(getWeekdayNumberFromISO('2026-12-10')).toBe(4);
    expect(getWeekdayNameFromISO('2026-12-11')).toBe('Friday');
    expect(getWeekdayNameFromISO('2026-12-12')).toBe('Saturday');
    expect(getWeekdayNameFromISO('2026-12-13')).toBe('Sunday');
    expect(getWeekdayNameFromISO('2026-12-14')).toBe('Monday');
    expect(getWeekdayNameFromISO('2026-12-15')).toBe('Tuesday');
    expect(getWeekdayNameFromISO('2026-12-16')).toBe('Wednesday');
    expect(getWeekdayNameFromISO('2026-12-17')).toBe('Thursday');
  });

  it('3. detects missing dates and duplicate dates in schedules', () => {
    const withGapAndDupe = [
      { scheduledDate: '2026-12-10' },
      { scheduledDate: '2026-12-11' },
      { scheduledDate: '2026-12-11' },
      { scheduledDate: '2026-12-13' },
    ];
    const result = detectScheduleGapsAndDuplicates(withGapAndDupe);
    expect(result.missingDates).toEqual(['2026-12-12']);
    expect(result.duplicateDates).toEqual(['2026-12-11']);
  });

  it('4, 5, 6. handles week, month, leap-year, and Dec-Jan year transitions without drift', () => {
    // Nov -> Dec month transition
    expect(addDaysISO('2026-11-28', 5)).toBe('2026-12-03');
    // Non-leap Feb -> Mar
    expect(addDaysISO('2026-02-27', 3)).toBe('2026-03-02');
    // Leap-year Feb -> Mar
    expect(addDaysISO('2024-02-28', 2)).toBe('2024-03-01');
    // Dec -> Jan year transition
    expect(addDaysISO('2026-12-28', 6)).toBe('2027-01-03');
    expect(getWeekdayNameFromISO('2027-01-01')).toBe('Friday');
  });

  it('7. preserves local calendar date across timezone boundaries', () => {
    // Simulate a node-postgres DATE value parsed at local midnight
    const pgLocalMidnight = new Date(2026, 11, 10); // 2026-12-10 local midnight
    const y = pgLocalMidnight.getFullYear();
    const m = String(pgLocalMidnight.getMonth() + 1).padStart(2, '0');
    const d = String(pgLocalMidnight.getDate()).padStart(2, '0');
    expect(`${y}-${m}-${d}`).toBe('2026-12-10');
    expect(getWeekdayNameFromISO(`${y}-${m}-${d}`)).toBe('Thursday');
  });

  it('9. sorts scheduled sessions chronologically regardless of stale dayOfWeek metadata', () => {
    const unsorted = [
      { id: 'b', scheduledDate: '2026-12-14', dayOfWeek: 1 },
      { id: 'a', scheduledDate: '2026-12-10', dayOfWeek: 4 },
      { id: 'c', scheduledDate: '2026-12-12', dayOfWeek: 2 },
    ];
    const sorted = sortScheduledChronologically(unsorted);
    expect(sorted.map((s) => s.scheduledDate)).toEqual([
      '2026-12-10',
      '2026-12-12',
      '2026-12-14',
    ]);
  });

  it('2. creates consecutive dates with matching weekdays in createWeekFromTemplate, duplicateWeek, and createScheduledSession', async () => {
    seedCloudStoreForTest();
    const bundle = cloudStore.getSnapshot();
    const tplWithDays = {
      ...bundle.programmeTemplates[0],
      days: [1, 2, 3, 4, 5, 6, 7].map((d) => ({
        dayOfWeek: d,
        dayName: 'Monday',
        templateCode: (d === 7 ? 'RECOVERY' : `W${((d - 1) % 3) + 1}`) as 'W1' | 'W2' | 'W3' | 'RECOVERY',
        title: d === 7 ? 'Cricket Match / Full Recovery' : `Workout ${((d - 1) % 3) + 1}`,
        focusLabel: d === 7 ? 'Recovery' : 'Strength',
        category: d === 7 ? 'Recovery' : 'Strength',
        isRecoveryDay: d === 7,
        isPreMatch: d === 6,
        exercises: [],
      })),
    };
    cloudStore.hydrateFromPayload({ ...bundle, programmeTemplates: [tplWithDays] });

    vi.spyOn(cloudStore, 'mutate').mockImplementation(async (_req, optimistic) => {
      if (optimistic) {
        const snap = cloudStore.getSnapshot();
        cloudStore.hydrateFromPayload({ ...snap, ...optimistic(snap) });
      }
      return { ok: true, idempotentReplay: false };
    });

    const { week, scheduled } = await createWeekFromTemplate(tplWithDays.id, {
      name: 'New Year Block',
      description: 'Dec-Jan consecutive test',
      startDate: '2026-12-28',
    });

    expect(week.startDate).toBe('2026-12-28');
    expect(week.endDate).toBe('2027-01-03');
    expect(scheduled).toHaveLength(7);
    expect(detectScheduleGapsAndDuplicates(scheduled)).toEqual({
      missingDates: [],
      duplicateDates: [],
    });
    for (const s of scheduled) {
      expect(s.dayName).toBe(getWeekdayNameFromISO(s.scheduledDate));
      expect(s.dayOfWeek).toBe(getWeekdayNumberFromISO(s.scheduledDate));
    }

    const copied = await duplicateWeek({
      sourceWeekNumber: week.weekNumber,
      mode: 'structure_and_targets',
      destinationName: 'Copied Block',
      destinationDescription: '',
      startDate: '2027-01-04',
    });
    expect(copied.scheduled.map((s) => s.scheduledDate)).toEqual([
      '2027-01-04',
      '2027-01-05',
      '2027-01-06',
      '2027-01-07',
      '2027-01-08',
      '2027-01-09',
      '2027-01-10',
    ]);
    for (const s of copied.scheduled) {
      expect(s.dayName).toBe(getWeekdayNameFromISO(s.scheduledDate));
    }

    const custom = await createScheduledSession(copied.week.weekNumber, {
      dayOfWeek: 1, // intentionally stale relative to 2027-01-15 (Friday)
      scheduledDate: '2027-01-15',
      title: 'Extra Conditioning',
      focusLabel: 'Conditioning',
      category: 'Conditioning',
      isRecoveryDay: false,
      isPreMatch: false,
    });
    expect(custom.dayName).toBe('Friday');
    expect(custom.dayOfWeek).toBe(5);
  });

  it('8. ProgrammePage displays authoritative weekdays, chronological order, matching week range, and preserves completed status', async () => {
    const user = userEvent.setup();
    seedCloudStoreForTest();
    const bundle = cloudStore.getSnapshot();
    // Inject stale dayName ('Monday') on a Thursday 2026-12-10 completed workout in Week 2
    const wk2 = bundle.scheduledWorkouts.filter((s) => s.weekNumber === 2);
    wk2[0].scheduledDate = '2026-12-10';
    wk2[0].dayName = 'Monday'; // deliberately wrong persisted label
    wk2[0].dayOfWeek = 1;
    wk2[0].status = 'completed';

    cloudStore.hydrateFromPayload(bundle);

    render(
      <MemoryRouter>
        <UndoProvider>
          <ProgrammePage />
        </UndoProvider>
      </MemoryRouter>
    );

    // Switch to Microcycle 2
    const wk2Btn = screen.getByRole('button', { name: /Microcycle 2/i });
    await user.click(wk2Btn);

    // Displayed range agrees with actual Week 2 sessions
    const range = getWeekDateRange(
      bundle.workoutWeeks.find((w) => w.weekNumber === 2),
      wk2
    );
    expect(range).toEqual({ startDate: '2026-12-10', endDate: '2026-12-17' });

    // Card for 2026-12-10 must show Thursday, NOT Monday, and preserve Completed badge
    const dateSpan = screen.getByText('2026-12-10');
    const card = dateSpan.closest('div[class*="rounded-xl"]') as HTMLElement;
    expect(card).toBeTruthy();
    expect(within(card).getByText(/Thursday/i)).toBeInTheDocument();
    expect(within(card).queryByText(/^Monday/i)).not.toBeInTheDocument();
    expect(within(card).getByText('Completed')).toBeInTheDocument();
  });

  it('10. exact Week 1 & Week 2 production DOM card order and template-vs-calendar subtitle', async () => {
    const user = userEvent.setup();
    seedCloudStoreForTest();
    const snap = cloudStore.getSnapshot();

    const wk1DatesScrambled = [
      { date: '2026-11-23', dayOfWeek: 1 },
      { date: '2026-11-24', dayOfWeek: 2 },
      { date: '2026-11-25', dayOfWeek: 3 },
      { date: '2026-12-03', dayOfWeek: 4 },
      { date: '2026-11-27', dayOfWeek: 5 },
      { date: '2026-12-04', dayOfWeek: 5 },
      { date: '2026-12-05', dayOfWeek: 6 },
    ];
    const wk2DatesScrambled = [
      { date: '2026-12-14', dayOfWeek: 1 },
      { date: '2026-12-15', dayOfWeek: 2 },
      { date: '2026-12-09', dayOfWeek: 3 },
      { date: '2026-12-16', dayOfWeek: 3 },
      { date: '2026-12-10', dayOfWeek: 4 },
      { date: '2026-12-11', dayOfWeek: 5 },
      { date: '2026-12-13', dayOfWeek: 7 },
    ];

    const wk1Items = snap.scheduledWorkouts.filter((s) => s.weekNumber === 1);
    const wk2Items = snap.scheduledWorkouts.filter((s) => s.weekNumber === 2);
    wk1Items.forEach((item, idx) => {
      item.scheduledDate = wk1DatesScrambled[idx].date;
      item.dayOfWeek = wk1DatesScrambled[idx].dayOfWeek;
      item.dayName = 'Monday'; // deliberately wrong template slot label
    });
    wk2Items.forEach((item, idx) => {
      item.scheduledDate = wk2DatesScrambled[idx].date;
      item.dayOfWeek = wk2DatesScrambled[idx].dayOfWeek;
      item.dayName = 'Monday';
    });

    cloudStore.hydrateFromPayload(snap);

    const { container } = render(
      <MemoryRouter>
        <UndoProvider>
          <ProgrammePage />
        </UndoProvider>
      </MemoryRouter>
    );

    const extractRenderedDates = () => {
      const dateEls = Array.from(
        container.querySelectorAll('div.grid.grid-cols-1.md\\:grid-cols-2.xl\\:grid-cols-3 span.tabular-nums')
      );
      expect(dateEls.length).toBeGreaterThan(0);
      return dateEls.map((el) => el.textContent?.trim() ?? '');
    };

    // Switch to Microcycle 1 and verify exact DOM card order
    await user.click(screen.getByRole('button', { name: /Microcycle 1/i }));
    expect(extractRenderedDates()).toEqual([
      '2026-11-23',
      '2026-11-24',
      '2026-11-25',
      '2026-11-27',
      '2026-12-03',
      '2026-12-04',
      '2026-12-05',
    ]);
    expect(screen.getByText(/2026-11-23 → 2026-12-05/)).toBeInTheDocument();

    // Switch to Microcycle 2 and verify exact DOM card order
    await user.click(screen.getByRole('button', { name: /Microcycle 2/i }));
    const wk2Rendered = extractRenderedDates();
    expect(wk2Rendered).toEqual([
      '2026-12-09',
      '2026-12-10',
      '2026-12-11',
      '2026-12-13',
      '2026-12-14',
      '2026-12-15',
      '2026-12-16',
    ]);
    for (let i = 1; i < wk2Rendered.length; i++) {
      expect(wk2Rendered[i - 1] <= wk2Rendered[i]).toBe(true);
    }
    expect(screen.getByText(/2026-12-09 → 2026-12-16/)).toBeInTheDocument();

    // Template weekday in sessionSubtitle must be normalized to actual calendar weekday while preserving focus parenthetical
    expect(
      formatSessionCalendarSubtitle(2, '2026-12-09', false, 'Week 2 — Monday (Upper Power & Overload)')
    ).toBe('Microcycle 2 — Wednesday (Upper Power & Overload)');

    // Workbook 7-day weekly split structure check
    expect(STANDARD_WEEKLY_SCHEDULE.map((d) => [d.dayName, d.templateCode, d.isPreMatch, d.isRecovery])).toEqual([
      ['Monday', 'W1', false, false],
      ['Tuesday', 'W2', false, false],
      ['Wednesday', 'W3', false, false],
      ['Thursday', 'W1', false, false],
      ['Friday', 'W2', false, false],
      ['Saturday', 'W3', true, false],
      ['Sunday', 'RECOVERY', false, true],
    ]);

    // Deterministic tie-breaker for multiple sessions sharing the same date
    const sameDate = sortScheduledChronologically([
      { id: 's2', scheduledDate: '2026-12-16', title: 'Workout B' },
      { id: 's1', scheduledDate: '2026-12-16', title: 'Workout A' },
    ]);
    expect(sameDate.map((s) => s.id)).toEqual(['s1', 's2']);
  });

  it('11. computeExerciseAnalytics excludes incomplete 0-set sessions from PRs and respects per-set weightKg', () => {
    const res = computeExerciseAnalytics(
      'Dumbbell Bench Press',
      [
        {
          id: 's-done',
          userId: 'u1',
          scheduledWorkoutId: 'sw1',
          templateId: 'tpl-w1',
          templateCode: 'W1',
          title: 'W1',
          sessionSubtitle: 'Week 1',
          weekNumber: 1,
          dayOfWeek: 1,
          sessionDate: '2026-12-10',
          status: 'completed',
          isPreMatch: false,
          prescribedSnapshot: [],
          startedAt: '',
          completedAt: '',
          updatedAt: '',
          version: 1,
          syncStatus: 'synced',
        },
        {
          id: 's-empty',
          userId: 'u1',
          scheduledWorkoutId: 'sw2',
          templateId: 'tpl-w1',
          templateCode: 'W1',
          title: 'W1',
          sessionSubtitle: 'Week 2',
          weekNumber: 2,
          dayOfWeek: 1,
          sessionDate: '2026-12-17',
          status: 'in_progress',
          isPreMatch: false,
          prescribedSnapshot: [],
          startedAt: '',
          completedAt: null,
          updatedAt: '',
          version: 1,
          syncStatus: 'synced',
        },
      ],
      [
        {
          id: 'l-done',
          sessionId: 's-done',
          userId: 'u1',
          exerciseId: 'ex-w1-1',
          orderIndex: 1,
          exerciseName: 'Dumbbell Bench Press',
          targetSets: 1,
          targetSetsDisplay: '1',
          targetRepsDisplay: '8-10',
          restLabel: '90 sec',
          warmupWeightKg: null,
          workingWeightKg: 20,
          completed: true,
          notes: '',
          nextSessionTarget: '',
          updatedAt: '',
          version: 1,
        },
        {
          id: 'l-empty',
          sessionId: 's-empty',
          userId: 'u1',
          exerciseId: 'ex-w1-1',
          orderIndex: 1,
          exerciseName: 'Dumbbell Bench Press',
          targetSets: 1,
          targetSetsDisplay: '1',
          targetRepsDisplay: '8-10',
          restLabel: '90 sec',
          warmupWeightKg: null,
          workingWeightKg: 100, // uncompleted prefill should NOT become a PR
          completed: false,
          notes: '',
          nextSessionTarget: '',
          updatedAt: '',
          version: 1,
        },
      ],
      [
        {
          id: 'sr-1',
          exerciseLogId: 'l-done',
          sessionId: 's-done',
          userId: 'u1',
          setNumber: 1,
          reps: 10,
          rawValue: '10',
          weightKg: 22.5,
          isCompleted: true,
          status: 'completed',
          needsReview: false,
          reviewReason: '',
          updatedAt: '',
        },
      ]
    );

    expect(res.records.maxWeightKg).toBe(22.5);
    expect(formatLocalDateISO(new Date(2026, 11, 17))).toBe('2026-12-17');
  });

  it('12. separates Training Phase from Programme Week and groups multi-week blocks into Monday-Sunday calendar weeks with Sunday recovery', async () => {
    const user = userEvent.setup();
    seedCloudStoreForTest();
    const snap = cloudStore.getSnapshot();

    // Replicate actual workbook Week 1 dates spanning 2 calendar weeks (Nov 24-28 & Dec 4-6)
    snap.workoutWeeks[0].name = 'Week 1 — Foundation Block';
    snap.workoutWeeks[0].phaseName = 'Foundation Block';
    snap.workoutWeeks[0].startDate = '2026-11-24';
    snap.workoutWeeks[0].endDate = '2026-12-06';

    const wk1Dates = [
      '2026-11-24', // Tue
      '2026-11-25', // Wed
      '2026-11-26', // Thu
      '2026-11-28', // Sat
      '2026-12-04', // Fri
      '2026-12-05', // Sat
      '2026-12-06', // Sun (Recovery)
    ];
    const wk1Items = snap.scheduledWorkouts.filter((s) => s.weekNumber === 1);
    wk1Items.forEach((item, idx) => {
      item.scheduledDate = wk1Dates[idx];
      item.dayOfWeek = getWeekdayNumberFromISO(wk1Dates[idx]);
      item.dayName = getWeekdayNameFromISO(wk1Dates[idx]);
    });

    cloudStore.hydrateFromPayload(snap);

    expect(resolveWeekPhaseAndTitle(snap.workoutWeeks[0])).toEqual({
      phaseName: 'Foundation Block',
      weekTitle: 'Microcycle 1',
    });

    const calGroups = groupSessionsByCalendarWeek(wk1Items);
    expect(calGroups).toHaveLength(2);
    expect(calGroups[0]).toMatchObject({ startDate: '2026-11-23', endDate: '2026-11-29' });
    expect(calGroups[1]).toMatchObject({ startDate: '2026-11-30', endDate: '2026-12-06' });

    const { container } = render(
      <MemoryRouter>
        <UndoProvider>
          <ProgrammePage />
        </UndoProvider>
      </MemoryRouter>
    );

    await user.click(screen.getByRole('button', { name: /Microcycle 1/i }));

    // Training Phase badge and Microcycle 1 heading are separate
    expect(screen.getAllByText('Foundation Block').length).toBeGreaterThan(0);
    expect(screen.getByRole('heading', { name: 'Microcycle 1' })).toBeInTheDocument();

    // Two Monday-Sunday calendar week sub-headers are rendered
    expect(screen.getByText('Calendar Week 1')).toBeInTheDocument();
    expect(screen.getByText('2026-11-23 → 2026-11-29')).toBeInTheDocument();
    expect(screen.getByText('Calendar Week 2')).toBeInTheDocument();
    expect(screen.getByText('2026-11-30 → 2026-12-06')).toBeInTheDocument();

    // Saturday Dec 5 is Workout 3, Sunday Dec 6 is Recovery (never on Saturday Dec 5)
    const dec5Card = screen.getByText('2026-12-05').closest('div[class*="rounded-xl"]') as HTMLElement;
    expect(within(dec5Card).getByText(/Saturday/i)).toBeInTheDocument();
    expect(within(dec5Card).queryByText(/0 Weight Sets · Active Rest/i)).not.toBeInTheDocument();

    const dec6Card = screen.getByText('2026-12-06').closest('div[class*="rounded-xl"]') as HTMLElement;
    expect(within(dec6Card).getByText(/Sunday/i)).toBeInTheDocument();
    expect(within(dec6Card).getByText(/0 Weight Sets · Active Rest/i)).toBeInTheDocument();

    // Full DOM sequence across both calendar weeks is strictly chronological
    const allDates = Array.from(container.querySelectorAll('div.grid span.tabular-nums')).map(
      (el) => el.textContent?.trim() ?? ''
    );
    expect(allDates).toEqual(wk1Dates);
  });
});
