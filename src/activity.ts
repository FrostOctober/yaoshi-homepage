export const ACTIVITY_GOAL = 4;
export const HEATMAP_WEEKS = 26;

export type ActivityLevel = 0 | 1 | 2 | 3 | 4;
export type ActivityDays = Record<string, string[]>;

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/** Local calendar day key (not UTC), so a note belongs to the user's day. */
export function dayKey(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function parseDayKey(key: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const date = new Date(year, month, day, 12);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month ||
    date.getDate() !== day
  ) {
    return null;
  }
  return date;
}

export function shiftLocalDay(date: Date, delta: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + delta, 12);
}

/** Monday-first week, matching the calendar grid. */
export function startOfWeek(date: Date): Date {
  const offsetFromMonday = (date.getDay() + 6) % 7;
  return shiftLocalDay(date, -offsetFromMonday);
}

/** Sunday-first week used by the Douban-style heatmap. */
export function startOfHeatmapWeek(date: Date): Date {
  return shiftLocalDay(date, -date.getDay());
}

export function activityLevel(count: number): ActivityLevel {
  if (!Number.isFinite(count) || count <= 0) return 0;
  return Math.min(ACTIVITY_GOAL, Math.floor(count)) as ActivityLevel;
}

/** Guard against malformed activity.json while keeping the stored format compact. */
export function sanitizeActivityDays(raw: unknown): ActivityDays {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: ActivityDays = {};
  for (const key of Object.keys(raw)) {
    if (!parseDayKey(key)) continue;
    const candidate = (raw as Record<string, unknown>)[key];
    if (!Array.isArray(candidate)) continue;
    const paths = candidate
      .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
      .map((value) => value.trim());
    if (paths.length > 0) result[key] = [...new Set(paths)];
  }
  return result;
}

export function addActiveNote(days: ActivityDays, key: string, path: string): boolean {
  if (!parseDayKey(key) || !path) return false;
  const existing = days[key];
  if (existing?.includes(path)) return false;
  if (existing) existing.push(path);
  else days[key] = [path];
  return true;
}

export function renameActiveNote(days: ActivityDays, oldPath: string, newPath: string): boolean {
  if (!oldPath || !newPath || oldPath === newPath) return false;
  let changed = false;
  for (const [key, paths] of Object.entries(days)) {
    const index = paths.indexOf(oldPath);
    if (index === -1) continue;
    const next = paths.slice();
    next[index] = newPath;
    days[key] = [...new Set(next)];
    changed = true;
  }
  return changed;
}

export function removeActiveNote(days: ActivityDays, path: string): boolean {
  let changed = false;
  for (const [key, paths] of Object.entries(days)) {
    if (!paths.includes(path)) continue;
    const next = paths.filter((candidate) => candidate !== path);
    if (next.length > 0) days[key] = next;
    else delete days[key];
    changed = true;
  }
  return changed;
}

export interface HeatmapCell {
  key: string;
  date: Date;
  count: number;
  level: ActivityLevel;
  isFuture: boolean;
}

/**
 * 26 Sunday-first columns. Column 0 is the newest (the week containing today)
 * on the left; columns become older towards the right. Within each column the
 * rows are Sunday -> Saturday. This is the layout of the Douban-style reference.
 */
export function buildHeatmap(
  today: Date,
  days: ActivityDays,
  weeks = HEATMAP_WEEKS,
): HeatmapCell[][] {
  const todayKey = dayKey(today);
  const currentWeekStart = startOfHeatmapWeek(today);
  return Array.from({ length: weeks }, (_, column) => {
    const weekStart = shiftLocalDay(currentWeekStart, -7 * column);
    return Array.from({ length: 7 }, (_, weekday) => {
      const date = shiftLocalDay(weekStart, weekday);
      const key = dayKey(date);
      const count = days[key]?.length ?? 0;
      return {
        key,
        date,
        count,
        level: activityLevel(count),
        isFuture: key > todayKey,
      };
    });
  });
}

export interface CalendarCell extends HeatmapCell {
  day: number;
  inMonth: boolean;
  isToday: boolean;
}

export function buildMonthCalendar(
  year: number,
  month: number,
  today: Date,
  days: ActivityDays,
): CalendarCell[][] {
  const first = new Date(year, month, 1, 12);
  const firstOffset = (first.getDay() + 6) % 7;
  const nextMonth = new Date(year, month + 1, 1, 12);
  const daysInMonth = Math.round((nextMonth.getTime() - first.getTime()) / 86_400_000);
  const weekCount = Math.ceil((firstOffset + daysInMonth) / 7);
  const gridStart = shiftLocalDay(first, -firstOffset);
  const todayKey = dayKey(today);
  const cells: CalendarCell[] = [];
  for (let index = 0; index < weekCount * 7; index += 1) {
    const date = shiftLocalDay(gridStart, index);
    const key = dayKey(date);
    const count = days[key]?.length ?? 0;
    cells.push({
      key,
      date,
      day: date.getDate(),
      inMonth: date.getFullYear() === year && date.getMonth() === month,
      isToday: key === todayKey,
      isFuture: key > todayKey,
      count,
      level: activityLevel(count),
    });
  }
  const weeks: CalendarCell[][] = [];
  for (let index = 0; index < cells.length; index += 7) {
    weeks.push(cells.slice(index, index + 7));
  }
  return weeks;
}
