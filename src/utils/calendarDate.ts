export const WEEKDAY_NAMES = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
] as const;

export function formatLocalDateISO(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getTodayLocalDateISO(now: Date = new Date()): string {
  return formatLocalDateISO(now);
}

export function isValidISODateString(dateISO: string): boolean {
  try {
    parseISODate(dateISO);
    return true;
  } catch {
    return false;
  }
}

export function parseISODate(dateISO: string): { year: number; month: number; day: number } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateISO.trim());
  if (!match) {
    throw new Error(`Invalid ISO date "${dateISO}". Expected YYYY-MM-DD.`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() + 1 !== month ||
    check.getUTCDate() !== day
  ) {
    throw new Error(`Non-existent calendar date "${dateISO}".`);
  }
  return { year, month, day };
}

export function addDaysISO(baseISO: string, days: number): string {
  const { year, month, day } = parseISODate(baseISO);
  const d = new Date(Date.UTC(year, month - 1, day + days));
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${dd}`;
}

/**
 * Returns ISO weekday number (1 = Monday ... 7 = Sunday) from an authoritative YYYY-MM-DD date.
 */
export function getWeekdayNumberFromISO(dateISO: string): number {
  const { year, month, day } = parseISODate(dateISO);
  const utcDay = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return utcDay === 0 ? 7 : utcDay;
}

/**
 * Returns the canonical English weekday name derived strictly from an authoritative YYYY-MM-DD date.
 */
export function getWeekdayNameFromISO(dateISO: string): string {
  const idx = getWeekdayNumberFromISO(dateISO) - 1;
  return WEEKDAY_NAMES[idx];
}

export function sortScheduledChronologically<
  T extends { scheduledDate: string; title?: string; id?: string },
>(items: readonly T[]): T[] {
  return [...items].sort(
    (a, b) =>
      a.scheduledDate.localeCompare(b.scheduledDate) ||
      (a.title ?? '').localeCompare(b.title ?? '') ||
      (a.id ?? '').localeCompare(b.id ?? '')
  );
}

export const MICROCYCLE_EXPLANATION =
  'A microcycle is a structured training unit within a larger training phase.';

export function formatMicrocycleLabel(weekNumber: number): string {
  return `Microcycle ${weekNumber}`;
}

export function formatSessionCalendarSubtitle(
  weekNumber: number,
  sessionDate: string,
  isPreMatch: boolean,
  rawSubtitle?: string
): string {
  const weekday = getWeekdayNameFromISO(sessionDate);
  const match = rawSubtitle?.match(
    /^(?:Week|Microcycle)\s+\d+\s+[—-]\s+(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)(.*)$/i
  );
  if (match) {
    const trailing = match[1] ?? '';
    return `Microcycle ${weekNumber} — ${weekday}${trailing}`;
  }
  if (!rawSubtitle) {
    return `Microcycle ${weekNumber} — ${weekday}${isPreMatch ? ' (Pre-Match Protocol)' : ''}`;
  }
  return rawSubtitle;
}

export function getWeekDateRange(
  week: { startDate: string; endDate: string } | undefined,
  weekSessions: readonly { scheduledDate: string }[]
): { startDate: string; endDate: string } | null {
  if (weekSessions.length > 0) {
    const dates = weekSessions.map((s) => s.scheduledDate).sort((a, b) => a.localeCompare(b));
    return {
      startDate: dates[0],
      endDate: dates[dates.length - 1],
    };
  }
  if (!week) return null;
  return { startDate: week.startDate, endDate: week.endDate };
}

/**
 * Returns the Monday–Sunday calendar week bounds containing `dateISO`.
 */
export function getCalendarWeekBounds(dateISO: string): { startDate: string; endDate: string } {
  const isoDay = getWeekdayNumberFromISO(dateISO); // 1 (Mon) .. 7 (Sun)
  const startDate = addDaysISO(dateISO, -(isoDay - 1));
  const endDate = addDaysISO(startDate, 6);
  return { startDate, endDate };
}

/**
 * Groups chronologically sorted sessions into Monday–Sunday calendar weeks.
 */
export function groupSessionsByCalendarWeek<
  T extends { scheduledDate: string; title?: string; id?: string },
>(sessions: readonly T[]): Array<{ startDate: string; endDate: string; sessions: T[] }> {
  const sorted = sortScheduledChronologically(sessions);
  const groups = new Map<string, { startDate: string; endDate: string; sessions: T[] }>();
  for (const s of sorted) {
    const bounds = getCalendarWeekBounds(s.scheduledDate);
    const key = `${bounds.startDate}..${bounds.endDate}`;
    let group = groups.get(key);
    if (!group) {
      group = { startDate: bounds.startDate, endDate: bounds.endDate, sessions: [] };
      groups.set(key, group);
    }
    group.sessions.push(s);
  }
  return Array.from(groups.values()).sort((a, b) => a.startDate.localeCompare(b.startDate));
}

/**
 * Extracts a clean Training Phase name and Training Microcycle title without conflating the two.
 */
export function resolveWeekPhaseAndTitle(week: {
  weekNumber: number;
  name: string;
  phaseName?: string;
}): { phaseName: string; weekTitle: string } {
  const explicitPhase = week.phaseName?.trim() ?? '';
  const match = week.name.match(/^(?:Week|Microcycle)\s+\d+\s*[—-]\s*(.+)$/i);
  const inferredPhase = match ? match[1].trim() : '';
  const phaseName = explicitPhase || inferredPhase || 'Training Phase';
  const weekTitle = formatMicrocycleLabel(week.weekNumber);
  return { phaseName, weekTitle };
}

export function resolveMicrocyclePhaseMap(
  weeks: readonly { weekNumber: number; name: string; phaseName?: string }[]
): Map<number, string> {
  const map = new Map<number, string>();
  for (const w of weeks) {
    map.set(w.weekNumber, resolveWeekPhaseAndTitle(w).phaseName);
  }
  return map;
}

export function groupWeeksByPhase<
  T extends { weekNumber: number; name: string; phaseName?: string },
>(weeks: readonly T[]): Array<{ phaseName: string; microcycles: T[] }> {
  const sorted = [...weeks].sort((a, b) => a.weekNumber - b.weekNumber);
  const byPhase = new Map<string, T[]>();
  for (const w of sorted) {
    const { phaseName } = resolveWeekPhaseAndTitle(w);
    const list = byPhase.get(phaseName) ?? [];
    list.push(w);
    byPhase.set(phaseName, list);
  }
  return Array.from(byPhase.entries()).map(([phaseName, microcycles]) => ({
    phaseName,
    microcycles,
  }));
}

export function detectScheduleGapsAndDuplicates(
  sessions: readonly { scheduledDate: string }[]
): { missingDates: string[]; duplicateDates: string[] } {
  if (sessions.length === 0) return { missingDates: [], duplicateDates: [] };
  const counts = new Map<string, number>();
  for (const s of sessions) {
    counts.set(s.scheduledDate, (counts.get(s.scheduledDate) ?? 0) + 1);
  }
  const sortedDates = [...counts.keys()].sort((a, b) => a.localeCompare(b));
  const duplicateDates = sortedDates.filter((d) => (counts.get(d) ?? 0) > 1);

  const missingDates: string[] = [];
  let cursor = sortedDates[0];
  const end = sortedDates[sortedDates.length - 1];
  while (cursor < end) {
    cursor = addDaysISO(cursor, 1);
    if (!counts.has(cursor)) {
      missingDates.push(cursor);
    }
  }
  return { missingDates, duplicateDates };
}
