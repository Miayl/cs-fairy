import { describe, expect, it } from 'vitest';
import { createProject, createThread, normalizeThreadNumber } from './model';

const fixedDate = new Date('2026-01-02T03:04:05.000Z');

describe('createProject', () => {
  it('creates a project with defaults and normalized name', () => {
    const project = createProject('  My chart  ', { id: 'project-1', now: fixedDate });

    expect(project).toEqual({
      schemaVersion: 1,
      id: 'project-1',
      name: 'My chart',
      createdAt: '2026-01-02T03:04:05.000Z',
      updatedAt: '2026-01-02T03:04:05.000Z',
      revision: 1,
      activeStep: 'images',
      images: [],
      threads: [],
    });
  });

  it('rejects an empty name', () => {
    expect(() => createProject('   ')).toThrow('Project name must not be empty.');
  });
});

describe('createThread', () => {
  it('defaults to the cross stitch type', () => {
    const thread = createThread({}, { id: 'thread-1', now: fixedDate });

    expect(thread).toEqual({
      id: 'thread-1',
      stitchType: 'cross',
      createdAt: '2026-01-02T03:04:05.000Z',
    });
  });

  it('stores a trimmed optional thread number', () => {
    const thread = createThread(
      { stitchType: 'half', number: '  DMC 310  ' },
      { id: 'thread-2', now: fixedDate },
    );

    expect(thread.stitchType).toBe('half');
    expect(thread.number).toBe('DMC 310');
  });

  it('omits blank thread numbers', () => {
    expect(createThread({ number: '   ' }).number).toBeUndefined();
  });
});

describe('normalizeThreadNumber', () => {
  it('normalizes empty values to undefined', () => {
    expect(normalizeThreadNumber(undefined)).toBeUndefined();
    expect(normalizeThreadNumber('')).toBeUndefined();
    expect(normalizeThreadNumber(' 42 ')).toBe('42');
  });
});
