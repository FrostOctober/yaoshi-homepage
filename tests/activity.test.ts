import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACTIVITY_GOAL,
  activityLevel,
  addActiveNote,
  buildHeatmap,
  buildMonthCalendar,
  dayKey,
  HEATMAP_WEEKS,
  parseDayKey,
  removeActiveNote,
  renameActiveNote,
  sanitizeActivityDays,
  startOfHeatmapWeek,
  startOfWeek,
  type ActivityDays,
} from '../src/activity';

const day = (year: number, month: number, date: number): Date => new Date(year, month - 1, date, 12);

test('day keys use the local calendar date and reject impossible dates', () => {
  assert.equal(dayKey(new Date(2026, 11, 22, 23, 59, 59)), '2026-12-22');
  assert.equal(dayKey(new Date(2026, 0, 1, 0, 0, 1)), '2026-01-01');
  assert.equal(dayKey(parseDayKey('2026-12-22') as Date), '2026-12-22');
  for (const invalid of ['', '2026-2-1', '2026-02-30', '2026-13-01', 'not-a-day']) {
    assert.equal(parseDayKey(invalid), null, invalid);
  }
});

test('four active notes fill a day; levels one through three get progressively deeper', () => {
  assert.equal(ACTIVITY_GOAL, 4);
  assert.deepEqual([-3, 0, 1, 2, 3, 4, 9].map(activityLevel), [0, 0, 1, 2, 3, 4, 4]);
  assert.equal(activityLevel(Number.NaN), 0);
});

test('one note counts only once per day, even when edited repeatedly', () => {
  const days: ActivityDays = {};
  assert.equal(addActiveNote(days, '2026-12-22', 'notes/alpha.md'), true);
  assert.equal(addActiveNote(days, '2026-12-22', 'notes/alpha.md'), false);
  assert.equal(addActiveNote(days, '2026-12-22', 'notes/beta.md'), true);
  assert.equal(addActiveNote(days, 'bad-day', 'ignored.md'), false);
  assert.deepEqual(days, {
    '2026-12-22': ['notes/alpha.md', 'notes/beta.md'],
  });
});

test('renaming and deleting notes keeps their activity history consistent', () => {
  const days: ActivityDays = {
    '2026-12-21': ['old.md', 'other.md'],
    '2026-12-22': ['old.md'],
  };
  assert.equal(renameActiveNote(days, 'old.md', 'renamed.md'), true);
  assert.deepEqual(days['2026-12-21'], ['renamed.md', 'other.md']);
  assert.deepEqual(days['2026-12-22'], ['renamed.md']);
  assert.equal(removeActiveNote(days, 'renamed.md'), true);
  assert.deepEqual(days, { '2026-12-21': ['other.md'] });
});

test('activity storage sanitizes malformed dates, values, paths, and duplicates', () => {
  assert.deepEqual(sanitizeActivityDays(null), {});
  assert.deepEqual(sanitizeActivityDays([]), {});
  assert.deepEqual(
    sanitizeActivityDays({
      '2026-12-22': [' a.md ', 'a.md', '', 42, 'b.md'],
      '2026-02-30': ['bad-date.md'],
      'not-a-date': ['x.md'],
      '2026-12-21': 'not-an-array',
      '2026-12-20': [],
      __proto__: { polluted: ['x'] },
    }),
    { '2026-12-22': ['a.md', 'b.md'] },
  );
});

test('heatmap is 26 Sunday-first weeks, newest on the left, matching the Douban reference', () => {
  assert.equal(HEATMAP_WEEKS, 26);
  const today = day(2026, 12, 22); // Tuesday
  assert.equal(dayKey(startOfWeek(today)), '2026-12-21');
  assert.equal(dayKey(startOfHeatmapWeek(today)), '2026-12-20');
  const days: ActivityDays = {
    '2026-12-21': ['a.md', 'b.md'],
    '2026-12-22': ['c.md'],
  };
  const weeks = buildHeatmap(today, days);
  assert.equal(weeks.length, 26);
  assert.equal(weeks[0]?.[0]?.key, '2026-12-20');
  assert.equal(weeks[0]?.[0]?.date.getDay(), 0);
  assert.equal(weeks[0]?.[1]?.key, '2026-12-21');
  assert.equal(weeks[0]?.[1]?.level, 2);
  assert.equal(weeks[0]?.[2]?.key, '2026-12-22');
  assert.equal(weeks[0]?.[2]?.level, 1);
  assert.equal(weeks[0]?.[3]?.isFuture, true);
  assert.equal(weeks[0]?.[2]?.isFuture, false);
  assert.equal(weeks[25]?.[0]?.key, '2026-06-28');
  assert.equal(weeks[25]?.[0]?.date.getDay(), 0);
  assert.equal(weeks[25]?.[6]?.date.getDay(), 6);
  assert.equal(weeks[25]?.[0]?.isFuture, false);
});

test('month calendar is Monday-first, includes adjacent month days, and carries activity', () => {
  const today = day(2026, 12, 22);
  const weeks = buildMonthCalendar(2026, 11, today, { '2026-12-22': ['c.md'] });
  assert.equal(weeks.length, 5);
  assert.equal(weeks.flat().length, 35);
  assert.equal(weeks[0]?.[0]?.key, '2026-11-30');
  assert.equal(weeks[0]?.[0]?.inMonth, false);
  assert.equal(weeks[0]?.[1]?.key, '2026-12-01');
  assert.equal(weeks[0]?.[1]?.inMonth, true);
  const todayCell = weeks.flat().find((cell) => cell.key === '2026-12-22');
  assert.equal(todayCell?.isToday, true);
  assert.equal(todayCell?.count, 1);
  assert.equal(todayCell?.level, 1);
  const futureCell = weeks.flat().find((cell) => cell.key === '2026-12-23');
  assert.equal(futureCell?.isFuture, true);
});
