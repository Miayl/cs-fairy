import { describe, expect, it } from 'vitest';
import { createImageGrid } from '../gridding/model';
import { createProject, type MarkingActivityDay, type ProjectImage } from './model';
import {
  countMarkedBaseCells,
  getLocalDateKey,
  getProjectStatistics,
  normalizeMarkingActivity,
  recordMarkingActivityDelta,
} from './statistics';

const fixedToday = new Date(2026, 0, 10, 12, 0, 0);

function createImage(id: string, kind: ProjectImage['kind'] = 'chart'): ProjectImage {
  return {
    id,
    kind,
    fileName: `${id}.png`,
    mimeType: 'image/png',
    size: 100,
    width: 100,
    height: 100,
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

function makeGrid(imageId: string, rows: number, columns: number, complete = true) {
  const grid = createImageGrid(imageId);
  grid.rows = rows;
  grid.columns = columns;
  if (complete) {
    grid.corners = {
      topLeft: { x: 0, y: 0 },
      topRight: { x: 1, y: 0 },
      bottomRight: { x: 1, y: 1 },
      bottomLeft: { x: 0, y: 1 },
    };
  }
  return grid;
}

describe('marking activity helpers', () => {
  it('formats local date keys', () => {
    expect(getLocalDateKey(new Date(2026, 0, 2, 23, 59))).toBe('2026-01-02');
    expect(getLocalDateKey(new Date(2026, 11, 31, 0, 1))).toBe('2026-12-31');
  });

  it('normalizes invalid, duplicate and unsorted activity entries', () => {
    const valid = [{ date: '2026-01-01', marked: 1, unmarked: 0 }];
    expect(normalizeMarkingActivity(valid)).toBe(valid);

    const normalized = normalizeMarkingActivity([
      { date: '2026-01-10', marked: 2, unmarked: 1 },
      { date: '2026-01-09', marked: 3, unmarked: 0 },
      { date: '2026-01-10', marked: 1, unmarked: 2 },
      { date: '2026-01-08', marked: 0, unmarked: 0 },
      { date: 'invalid', marked: 1, unmarked: 0 },
      { date: '2026-02-30', marked: 1, unmarked: 0 },
      { date: '2026-01-07', marked: -1, unmarked: 0 },
      { date: '2026-01-06', marked: 1, unmarked: 1, extra: true },
    ]);

    expect(normalized).toEqual([
      { date: '2026-01-06', marked: 1, unmarked: 1 },
      { date: '2026-01-08', marked: 0, unmarked: 0 },
      { date: '2026-01-09', marked: 3, unmarked: 0 },
      { date: '2026-01-10', marked: 3, unmarked: 3 },
    ]);
    expect(normalizeMarkingActivity(undefined)).toEqual([]);
  });

  it('adds signed marking deltas to the matching day and keeps entries sorted', () => {
    const start: MarkingActivityDay[] = [{ date: '2026-01-05', marked: 2, unmarked: 0 }];
    const addedDay = recordMarkingActivityDelta(start, '2026-01-03', 3);
    expect(addedDay).toEqual([
      { date: '2026-01-03', marked: 3, unmarked: 0 },
      { date: '2026-01-05', marked: 2, unmarked: 0 },
    ]);

    const markedMore = recordMarkingActivityDelta(addedDay, '2026-01-03', 2);
    expect(markedMore).toEqual([
      { date: '2026-01-03', marked: 5, unmarked: 0 },
      { date: '2026-01-05', marked: 2, unmarked: 0 },
    ]);

    const removed = recordMarkingActivityDelta(markedMore, '2026-01-03', -4);
    expect(removed).toEqual([
      { date: '2026-01-03', marked: 5, unmarked: 4 },
      { date: '2026-01-05', marked: 2, unmarked: 0 },
    ]);
    expect(recordMarkingActivityDelta(removed, '2026-01-03', 0)).toEqual(removed);
    expect(recordMarkingActivityDelta(removed, 'invalid', 2)).toEqual(removed);
  });

  it('counts unique base cells including split parts', () => {
    expect(
      countMarkedBaseCells([
        { row: 0, column: 0 },
        { row: 0, column: 0, part: 'topRight' },
        { row: 1, column: 2, part: 'topLeft' },
        { row: 1, column: 2, part: 'bottomRight' },
        { row: 2, column: 1 },
      ]),
    ).toBe(3);
  });
});

describe('getProjectStatistics', () => {
  it('aggregates complete chart grids, markings and daily progress', () => {
    const project = createProject('Stats', { id: 'project-stats' });
    project.images = [
      createImage('image-a'),
      createImage('image-b'),
      createImage('image-incomplete'),
      createImage('image-key', 'key'),
    ];
    project.grids = [
      makeGrid('image-a', 2, 3),
      makeGrid('image-b', 2, 2),
      makeGrid('image-incomplete', 10, 10, false),
    ];
    project.markings = [
      {
        imageId: 'image-a',
        cells: [
          { row: 0, column: 0 },
          { row: 0, column: 0, part: 'topRight' },
          { row: 1, column: 2, part: 'topRight' },
          { row: 1, column: 2, part: 'bottomLeft' },
          { row: 5, column: 0 },
        ],
      },
      { imageId: 'image-b', cells: [{ row: 0, column: 1 }] },
      { imageId: 'image-key', cells: [{ row: 0, column: 0 }] },
    ];
    project.markingActivity = [
      { date: '2026-01-10', marked: 3, unmarked: 1 },
      { date: '2026-01-09', marked: 2, unmarked: 0 },
      { date: '2026-01-07', marked: 5, unmarked: 2 },
      { date: '2026-01-06', marked: 0, unmarked: 2 },
    ];

    const stats = getProjectStatistics(project, fixedToday);

    expect(stats.totalStitches).toBe(10);
    expect(stats.markedStitches).toBe(3);
    expect(stats.remainingStitches).toBe(7);
    expect(stats.completionPercent).toBeCloseTo(30, 6);
    expect(stats.chartProgress).toEqual([
      {
        imageId: 'image-a',
        fileName: 'image-a.png',
        totalStitches: 6,
        markedStitches: 2,
        remainingStitches: 4,
        completionPercent: (2 / 6) * 100,
      },
      {
        imageId: 'image-b',
        fileName: 'image-b.png',
        totalStitches: 4,
        markedStitches: 1,
        remainingStitches: 3,
        completionPercent: 25,
      },
    ]);
    expect(stats.today).toBe('2026-01-10');
    expect(stats.todayMarked).toBe(3);
    expect(stats.todayUnmarked).toBe(1);
    expect(stats.activeDays).toBe(3);
    expect(stats.averageMarkedPerActiveDay).toBeCloseTo(10 / 3, 6);
    expect(stats.currentStreak).toBe(2);
    expect(stats.longestStreak).toBe(2);
    expect(stats.bestDay).toEqual({
      date: '2026-01-07',
      marked: 5,
      unmarked: 2,
      net: 3,
    });
    expect(stats.estimatedRemainingActiveDays).toBe(3);
    expect(stats.recentDays).toHaveLength(14);
    expect(stats.recentDays[0]).toEqual({ date: '2025-12-28', marked: 0, unmarked: 0 });
    expect(stats.recentDays.at(-1)).toEqual({ date: '2026-01-10', marked: 3, unmarked: 1 });
    expect(stats.activityDays).toEqual([
      { date: '2026-01-10', marked: 3, unmarked: 1, net: 2 },
      { date: '2026-01-09', marked: 2, unmarked: 0, net: 2 },
      { date: '2026-01-07', marked: 5, unmarked: 2, net: 3 },
      { date: '2026-01-06', marked: 0, unmarked: 2, net: -2 },
    ]);
  });

  it('keeps a streak alive through yesterday and completes finished projects', () => {
    const project = createProject('Streak', { id: 'project-streak' });
    project.images = [createImage('image-a')];
    project.grids = [makeGrid('image-a', 1, 2)];
    project.markings = [{ imageId: 'image-a', cells: [{ row: 0, column: 0 }] }];
    project.markingActivity = [
      { date: '2026-01-09', marked: 2, unmarked: 0 },
      { date: '2026-01-08', marked: 1, unmarked: 0 },
      { date: '2026-01-05', marked: 1, unmarked: 0 },
      { date: '2026-01-04', marked: 1, unmarked: 0 },
      { date: '2026-01-03', marked: 1, unmarked: 0 },
    ];

    const streak = getProjectStatistics(project, fixedToday);
    expect(streak.currentStreak).toBe(2);
    expect(streak.longestStreak).toBe(3);
    expect(streak.bestDay?.date).toBe('2026-01-09');

    const finished = getProjectStatistics(
      {
        ...project,
        markings: [
          {
            imageId: 'image-a',
            cells: [
              { row: 0, column: 0 },
              { row: 0, column: 1 },
            ],
          },
        ],
      },
      fixedToday,
    );
    expect(finished.remainingStitches).toBe(0);
    expect(finished.completionPercent).toBe(100);
    expect(finished.estimatedRemainingActiveDays).toBe(0);
  });
});
