import { isGridComplete } from '../gridding/model';
import {
  type GridCellRef,
  getImageDisplayName,
  gridCellBaseKey,
  type MarkingActivityDay,
  type Project,
} from './model';

const DATE_KEY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
export const RECENT_DAY_COUNT = 14;
export const RECENT_MONTH_COUNT = 12;
export const MIN_RECENT_YEAR_COUNT = 5;

export function getLocalDateKey(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function isValidMarkingDateKey(value: string): boolean {
  const match = DATE_KEY_PATTERN.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

function addDays(dateKey: string, days: number): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  const date = new Date(year ?? 1970, (month ?? 1) - 1, (day ?? 1) + days);
  return getLocalDateKey(date);
}

export function normalizeMarkingActivity(value: unknown): MarkingActivityDay[] {
  if (!Array.isArray(value)) return [];
  const byDate = new Map<string, MarkingActivityDay>();
  const entries: MarkingActivityDay[] = [];
  let changed = false;

  for (const candidate of value) {
    if (typeof candidate !== 'object' || candidate === null) {
      changed = true;
      continue;
    }
    const raw = candidate as Partial<MarkingActivityDay>;
    if (
      typeof raw.date !== 'string' ||
      !isValidMarkingDateKey(raw.date) ||
      typeof raw.marked !== 'number' ||
      !Number.isInteger(raw.marked) ||
      raw.marked < 0 ||
      typeof raw.unmarked !== 'number' ||
      !Number.isInteger(raw.unmarked) ||
      raw.unmarked < 0
    ) {
      changed = true;
      continue;
    }
    if (Object.keys(raw).length !== 3) changed = true;

    const existing = byDate.get(raw.date);
    if (existing) {
      existing.marked += raw.marked;
      existing.unmarked += raw.unmarked;
      changed = true;
      continue;
    }
    const entry: MarkingActivityDay = {
      date: raw.date,
      marked: raw.marked,
      unmarked: raw.unmarked,
    };
    byDate.set(raw.date, entry);
    entries.push(entry);
  }

  const sorted = [...entries].sort((left, right) => left.date.localeCompare(right.date));
  if (sorted.some((entry, index) => entry !== entries[index])) changed = true;
  return changed ? sorted : (value as MarkingActivityDay[]);
}

export function recordMarkingActivityDelta(
  activity: readonly MarkingActivityDay[],
  date: string,
  delta: number,
): MarkingActivityDay[] {
  if (!Number.isInteger(delta) || delta === 0 || !isValidMarkingDateKey(date)) {
    return [...activity];
  }
  const markedDelta = Math.max(0, delta);
  const unmarkedDelta = Math.max(0, -delta);
  const index = activity.findIndex((entry) => entry.date === date);
  if (index >= 0) {
    const existing = activity[index];
    if (!existing) return [...activity];
    const next = [...activity];
    next[index] = {
      date,
      marked: existing.marked + markedDelta,
      unmarked: existing.unmarked + unmarkedDelta,
    };
    return next;
  }
  return [...activity, { date, marked: markedDelta, unmarked: unmarkedDelta }].sort((left, right) =>
    left.date.localeCompare(right.date),
  );
}

export function countMarkedBaseCells(cells: readonly GridCellRef[]): number {
  const keys = new Set<string>();
  for (const cell of cells) keys.add(gridCellBaseKey(cell));
  return keys.size;
}

export type ActivityChartScale = 'day' | 'month' | 'year';

export interface MarkingChartBucket {
  key: string;
  marked: number;
  unmarked: number;
}

type ActivityEntry = Pick<MarkingActivityDay, 'date' | 'marked' | 'unmarked'>;

export interface MarkingChartRange {
  start: string;
  end: string;
}

export interface MarkingChartBounds {
  min: string;
  latest: string;
  max: string;
}

function defaultRangeCount(scale: ActivityChartScale): number {
  if (scale === 'day') return RECENT_DAY_COUNT;
  if (scale === 'month') return RECENT_MONTH_COUNT;
  return MIN_RECENT_YEAR_COUNT;
}

function earlierKey(left: string, right: string): string {
  if (left <= right) return left;
  return right;
}

function laterKey(left: string, right: string): string {
  if (left >= right) return left;
  return right;
}

function periodKeyForDate(scale: ActivityChartScale, date: string): string {
  if (scale === 'day') return date;
  if (scale === 'month') return date.slice(0, 7);
  return date.slice(0, 4);
}

function canonicalChartPeriodKey(scale: ActivityChartScale, value: string): string | null {
  if (scale === 'day') return isValidMarkingDateKey(value) ? value : null;
  if (scale === 'month') return /^\d{4}-(0[1-9]|1[0-2])$/.test(value) ? value : null;
  return /^\d{4}$/.test(value) ? value : null;
}

function shiftChartPeriodKey(scale: ActivityChartScale, key: string, delta: number): string {
  if (scale === 'day') return addDays(key, delta);
  if (scale === 'year') return String(Number(key) + delta).padStart(4, '0');
  const [year, month] = key.split('-').map(Number);
  const date = new Date(year ?? 1970, (month ?? 1) - 1 + delta, 1);
  return `${String(date.getFullYear()).padStart(4, '0')}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

export function getMarkingChartBounds(
  scale: ActivityChartScale,
  activity: readonly Pick<MarkingActivityDay, 'date'>[],
  todayKey: string = getLocalDateKey(),
): MarkingChartBounds {
  const fallbackToday = getLocalDateKey();
  const todayPeriod =
    canonicalChartPeriodKey(scale, periodKeyForDate(scale, todayKey)) ??
    canonicalChartPeriodKey(scale, periodKeyForDate(scale, fallbackToday));
  const latest = todayPeriod ?? periodKeyForDate(scale, fallbackToday);
  let min = latest;
  for (const entry of activity) {
    const key = canonicalChartPeriodKey(scale, periodKeyForDate(scale, entry.date));
    if (key && key < min) min = key;
  }
  return { min, latest, max: shiftChartPeriodKey(scale, latest, defaultRangeCount(scale)) };
}

export function getDefaultMarkingChartRange(
  scale: ActivityChartScale,
  todayKey: string = getLocalDateKey(),
  earliestPeriod?: string,
): MarkingChartRange {
  const fallbackToday = getLocalDateKey();
  const todayCandidate = periodKeyForDate(scale, todayKey);
  const fallbackCandidate = periodKeyForDate(scale, fallbackToday);
  const end = canonicalChartPeriodKey(scale, todayCandidate) ?? fallbackCandidate;
  const desiredStart = shiftChartPeriodKey(scale, end, -(defaultRangeCount(scale) - 1));
  const earliest = earliestPeriod ? canonicalChartPeriodKey(scale, earliestPeriod) : null;
  const start = earliest && earliest <= end ? laterKey(desiredStart, earliest) : desiredStart;
  return { start, end };
}

export function normalizeMarkingChartRange(
  scale: ActivityChartScale,
  range: MarkingChartRange,
  todayKey: string = getLocalDateKey(),
  bounds?: MarkingChartBounds,
): MarkingChartRange {
  const today = getDefaultMarkingChartRange(scale, todayKey).end;
  const minCandidate = bounds ? canonicalChartPeriodKey(scale, bounds.min) : null;
  const maxCandidate = bounds ? canonicalChartPeriodKey(scale, bounds.max) : null;
  const maxEnd = maxCandidate ? laterKey(maxCandidate, today) : today;
  const min = minCandidate && minCandidate <= maxEnd ? minCandidate : undefined;
  const latestCandidate = bounds ? canonicalChartPeriodKey(scale, bounds.latest) : null;
  const latest = latestCandidate && latestCandidate <= maxEnd ? latestCandidate : today;
  const defaults = getDefaultMarkingChartRange(scale, todayKey, min);
  const endCandidate = canonicalChartPeriodKey(scale, range.end) ?? defaults.end;
  let end = earlierKey(endCandidate, maxEnd);
  if (min && end < min) end = min;
  let startCandidate = canonicalChartPeriodKey(scale, range.start) ?? defaults.start;
  const startUpper = earlierKey(latest, end);
  if (startCandidate > startUpper) startCandidate = startUpper;
  if (min && startCandidate < min) startCandidate = min;
  return { start: startCandidate, end };
}

function enumerateChartPeriodKeys(scale: ActivityChartScale, range: MarkingChartRange): string[] {
  const start = earlierKey(range.start, range.end);
  const end = laterKey(range.start, range.end);
  const keys: string[] = [];
  let current = start;
  for (let guard = 0; guard < 100000; guard += 1) {
    keys.push(current);
    if (current === end) break;
    current = shiftChartPeriodKey(scale, current, 1);
  }
  return keys;
}

function aggregateActivity(
  activity: readonly ActivityEntry[],
  keyForDate: (date: string) => string,
): Map<string, { marked: number; unmarked: number }> {
  const buckets = new Map<string, { marked: number; unmarked: number }>();
  for (const entry of activity) {
    const key = keyForDate(entry.date);
    const total = buckets.get(key) ?? { marked: 0, unmarked: 0 };
    total.marked += entry.marked;
    total.unmarked += entry.unmarked;
    buckets.set(key, total);
  }
  return buckets;
}

function toChartBucket(
  key: string,
  totals: ReadonlyMap<string, { marked: number; unmarked: number }>,
): MarkingChartBucket {
  const total = totals.get(key);
  return { key, marked: total?.marked ?? 0, unmarked: total?.unmarked ?? 0 };
}

export function buildMarkingChartBuckets(
  activity: readonly ActivityEntry[],
  scale: ActivityChartScale,
  range: MarkingChartRange = getDefaultMarkingChartRange(scale),
): MarkingChartBucket[] {
  const keyForDate =
    scale === 'day'
      ? (date: string) => date
      : scale === 'month'
        ? (date: string) => date.slice(0, 7)
        : (date: string) => date.slice(0, 4);
  const totals = aggregateActivity(activity, keyForDate);
  return enumerateChartPeriodKeys(scale, range).map((key) => toChartBucket(key, totals));
}

export interface ImageProgress {
  imageId: string;
  name: string;
  totalStitches: number;
  markedStitches: number;
  remainingStitches: number;
  completionPercent: number;
}

export interface MarkingActivitySummary extends MarkingActivityDay {
  net: number;
}

export interface ProjectStatistics {
  totalStitches: number;
  markedStitches: number;
  remainingStitches: number;
  completionPercent: number;
  chartProgress: ImageProgress[];
  today: string;
  todayMarked: number;
  todayUnmarked: number;
  activeDays: number;
  averageMarkedPerActiveDay: number;
  currentStreak: number;
  longestStreak: number;
  bestDay: MarkingActivitySummary | null;
  estimatedRemainingActiveDays: number | null;
  recentDays: MarkingActivityDay[];
  activityDays: MarkingActivitySummary[];
}

function toActivitySummary(entry: MarkingActivityDay): MarkingActivitySummary {
  return {
    date: entry.date,
    marked: entry.marked,
    unmarked: entry.unmarked,
    net: entry.marked - entry.unmarked,
  };
}

function computeStreaks(
  productiveDates: ReadonlySet<string>,
  today: string,
): {
  currentStreak: number;
  longestStreak: number;
} {
  const chronological = [...productiveDates].sort((left, right) => left.localeCompare(right));
  let longestStreak = 0;
  let running = 0;
  let previous: string | null = null;
  for (const date of chronological) {
    if (previous !== null && addDays(previous, 1) === date) {
      running += 1;
    } else {
      running = 1;
    }
    longestStreak = Math.max(longestStreak, running);
    previous = date;
  }

  let currentStreak = 0;
  let cursor = today;
  if (!productiveDates.has(cursor)) {
    const yesterday = addDays(today, -1);
    if (!productiveDates.has(yesterday)) {
      return { currentStreak: 0, longestStreak };
    }
    cursor = yesterday;
  }
  while (productiveDates.has(cursor)) {
    currentStreak += 1;
    cursor = addDays(cursor, -1);
  }
  return { currentStreak, longestStreak };
}

export type ProjectStatisticsInput = Pick<
  Project,
  'images' | 'grids' | 'markings' | 'markingActivity'
>;

export function getProjectStatistics(
  project: ProjectStatisticsInput,
  now: Date = new Date(),
): ProjectStatistics {
  const gridByImageId = new Map(project.grids.map((grid) => [grid.imageId, grid]));
  const markingByImageId = new Map(
    (project.markings ?? []).map((marking) => [marking.imageId, marking]),
  );
  const chartProgress: ImageProgress[] = [];
  let totalStitches = 0;
  let markedStitches = 0;

  for (const image of project.images) {
    if (image.kind !== 'chart') continue;
    const grid = gridByImageId.get(image.id);
    if (!grid || !isGridComplete(grid.corners)) continue;
    const imageTotal = grid.rows * grid.columns;
    const markedKeys = new Set<string>();
    const marking = markingByImageId.get(image.id);
    for (const cell of marking?.cells ?? []) {
      if (cell.row < 0 || cell.column < 0 || cell.row >= grid.rows || cell.column >= grid.columns) {
        continue;
      }
      markedKeys.add(gridCellBaseKey(cell));
    }
    const imageMarked = Math.min(imageTotal, markedKeys.size);
    const imageRemaining = imageTotal - imageMarked;
    totalStitches += imageTotal;
    markedStitches += imageMarked;
    chartProgress.push({
      imageId: image.id,
      name: getImageDisplayName(image),
      totalStitches: imageTotal,
      markedStitches: imageMarked,
      remainingStitches: imageRemaining,
      completionPercent: imageTotal > 0 ? (imageMarked / imageTotal) * 100 : 0,
    });
  }

  const remainingStitches = Math.max(0, totalStitches - markedStitches);
  const completionPercent = totalStitches > 0 ? (markedStitches / totalStitches) * 100 : 0;
  const today = getLocalDateKey(now);
  const activity = normalizeMarkingActivity(project.markingActivity).filter(
    (entry) => entry.marked > 0 || entry.unmarked > 0,
  );
  const activityByDate = new Map(activity.map((entry) => [entry.date, entry]));
  const todayEntry = activityByDate.get(today);
  const productiveDays = activity.filter((entry) => entry.marked > 0);
  const totalMarkedActivity = productiveDays.reduce((sum, entry) => sum + entry.marked, 0);
  const activeDays = productiveDays.length;
  const averageMarkedPerActiveDay = activeDays > 0 ? totalMarkedActivity / activeDays : 0;
  const productiveDates = new Set(productiveDays.map((entry) => entry.date));
  const { currentStreak, longestStreak } = computeStreaks(productiveDates, today);
  let bestDay: MarkingActivitySummary | null = null;
  for (const entry of productiveDays) {
    if (!bestDay || entry.marked >= bestDay.marked) {
      bestDay = toActivitySummary(entry);
    }
  }
  const estimatedRemainingActiveDays =
    totalStitches > 0 && remainingStitches === 0
      ? 0
      : averageMarkedPerActiveDay > 0
        ? Math.ceil(remainingStitches / averageMarkedPerActiveDay)
        : null;
  const recentDays = enumerateChartPeriodKeys('day', getDefaultMarkingChartRange('day', today)).map(
    (key) => {
      const entry = activityByDate.get(key);
      return {
        date: key,
        marked: entry?.marked ?? 0,
        unmarked: entry?.unmarked ?? 0,
      };
    },
  );
  const activityDays = activity.map(toActivitySummary).reverse();

  return {
    totalStitches,
    markedStitches,
    remainingStitches,
    completionPercent,
    chartProgress,
    today,
    todayMarked: todayEntry?.marked ?? 0,
    todayUnmarked: todayEntry?.unmarked ?? 0,
    activeDays,
    averageMarkedPerActiveDay,
    currentStreak,
    longestStreak,
    bestDay,
    estimatedRemainingActiveDays,
    recentDays,
    activityDays,
  };
}
