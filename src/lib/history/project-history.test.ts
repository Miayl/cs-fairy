import { describe, expect, it } from 'vitest';
import { type ProjectAction, transitionProject } from '../../domain/project/actions';
import {
  createProject,
  type Floss,
  type Project,
  type ProjectImage,
} from '../../domain/project/model';
import {
  createEmptyHistory,
  createHistoryEntry,
  type HistoryOperationResult,
  limitHistory,
  MAX_HISTORY_ENTRIES,
  type ProjectHistory,
  recordHistoryEntry,
  redoProject,
  undoProject,
} from './project-history';

function commit(project: Project, history: ProjectHistory, action: ProjectAction) {
  const transition = transitionProject(project, action);
  const entry = createHistoryEntry('Test action', transition.patches, transition.inversePatches);
  return {
    project: transition.project,
    history: recordHistoryEntry(history, entry),
  };
}

function requireResult(result: HistoryOperationResult | null): HistoryOperationResult {
  if (!result) throw new Error('Expected a history operation result.');
  return result;
}

describe('project history', () => {
  it('returns null when there is nothing to undo or redo', () => {
    const project = createProject('Chart', { id: 'project-1' });
    const history = createEmptyHistory(project.id);

    expect(undoProject(project, history)).toBeNull();
    expect(redoProject(project, history)).toBeNull();
  });

  it('undoes and redoes actions in order', () => {
    const start = createProject('Chart', { id: 'project-1' });
    const state = commit(start, createEmptyHistory(start.id), {
      type: 'renameProject',
      name: 'First',
    });
    const renamed = commit(state.project, state.history, {
      type: 'renameProject',
      name: 'Second',
    });

    expect(renamed.project.name).toBe('Second');

    const undoSecond = requireResult(undoProject(renamed.project, renamed.history));
    expect(undoSecond.project.name).toBe('First');
    expect(undoSecond.history.future).toHaveLength(1);

    const undoFirst = requireResult(undoProject(undoSecond.project, undoSecond.history));
    expect(undoFirst.project.name).toBe('Chart');
    expect(undoFirst.history.past).toHaveLength(0);

    const redoFirst = requireResult(redoProject(undoFirst.project, undoFirst.history));
    expect(redoFirst.project.name).toBe('First');

    const redoSecond = requireResult(redoProject(redoFirst.project, redoFirst.history));
    expect(redoSecond.project.name).toBe('Second');
    expect(redoSecond.history.future).toHaveLength(0);
  });

  it('clears redo entries when a new action is recorded', () => {
    const start = createProject('Chart', { id: 'project-1' });
    const renamed = commit(start, createEmptyHistory(start.id), {
      type: 'renameProject',
      name: 'Renamed',
    });
    const undone = requireResult(undoProject(renamed.project, renamed.history));

    expect(undone.history.future).toHaveLength(1);

    const next = commit(undone.project, undone.history, {
      type: 'setActiveStep',
      step: 'tracing',
    });

    expect(next.history.future).toHaveLength(0);
    expect(next.project.activeStep).toBe('tracing');
  });

  it('keeps only the latest 30 actions in the undo history', () => {
    let project = createProject('Chart', { id: 'project-1' });
    let history = createEmptyHistory(project.id);
    for (let index = 0; index < MAX_HISTORY_ENTRIES + 5; index += 1) {
      const next = commit(project, history, {
        type: 'renameProject',
        name: `Name ${index}`,
      });
      project = next.project;
      history = next.history;
    }

    expect(history.past).toHaveLength(MAX_HISTORY_ENTRIES);
    expect(history.past[0]?.label).toBe('Test action');

    for (let index = 0; index < MAX_HISTORY_ENTRIES; index += 1) {
      const undone = requireResult(undoProject(project, history));
      project = undone.project;
      history = undone.history;
    }
    expect(project.name).toBe('Name 4');
    expect(undoProject(project, history)).toBeNull();
    expect(history.future).toHaveLength(MAX_HISTORY_ENTRIES);

    const redone = requireResult(redoProject(project, history));
    expect(redone.project.name).toBe('Name 5');
    expect(redone.history.past).toHaveLength(1);
  });

  it('trims legacy histories with more than 30 entries', () => {
    const history: ProjectHistory = {
      projectId: 'project-1',
      past: Array.from({ length: 35 }, (_, index) => createHistoryEntry(`Past ${index}`, [], [])),
      future: Array.from({ length: 32 }, (_, index) =>
        createHistoryEntry(`Future ${index}`, [], []),
      ),
    };

    const limited = limitHistory(history);
    expect(limited.past).toHaveLength(MAX_HISTORY_ENTRIES);
    expect(limited.past[0]?.label).toBe('Past 5');
    expect(limited.past.at(-1)?.label).toBe('Past 34');
    expect(limited.future).toHaveLength(MAX_HISTORY_ENTRIES);
    expect(limited.future[0]?.label).toBe('Future 2');
    expect(limitHistory(limited)).toBe(limited);
  });

  it('undoes nested floss changes', () => {
    const start = createProject('Chart', { id: 'project-1' });
    const floss: Floss = {
      id: 'floss-1',
      stitchType: 'cross',
      count: 2,
      brand: 'dmc',
      number: '310',
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    const added = commit(start, createEmptyHistory(start.id), { type: 'addFloss', floss });
    const updated = commit(added.project, added.history, {
      type: 'updateFloss',
      flossId: 'floss-1',
      changes: { stitchType: 'backstitch', brand: 'anchor', number: '' },
    });

    expect(updated.project.flosses[0].stitchType).toBe('backstitch');
    expect(updated.project.flosses[0].brand).toBe('anchor');
    expect(updated.project.flosses[0].number).toBeUndefined();

    const undone = requireResult(undoProject(updated.project, updated.history));
    expect(undone.project.flosses[0]).toEqual(floss);
  });

  it('undoes grid changes and restores grids with their image', () => {
    const start = createProject('Chart', { id: 'project-1' });
    const image: ProjectImage = {
      id: 'image-1',
      kind: 'chart',
      fileName: 'chart.png',
      mimeType: 'image/png',
      size: 500,
      width: 50,
      height: 60,
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    const withImage = commit(start, createEmptyHistory(start.id), { type: 'addImage', image });
    const withGrid = commit(withImage.project, withImage.history, {
      type: 'setGridCorner',
      imageId: image.id,
      corner: 'topLeft',
      point: { x: 0.1, y: 0.2 },
    });
    const removed = commit(withGrid.project, withGrid.history, {
      type: 'removeImage',
      imageId: image.id,
    });
    expect(removed.project.grids).toEqual([]);

    const undoRemove = requireResult(undoProject(removed.project, removed.history));
    expect(undoRemove.project.images).toEqual([image]);
    expect(undoRemove.project.grids[0].corners.topLeft).toEqual({ x: 0.1, y: 0.2 });

    const undoCorner = requireResult(undoProject(undoRemove.project, undoRemove.history));
    expect(undoCorner.project.grids).toEqual([]);
    expect(undoCorner.project.images).toEqual([image]);
  });

  it('undoes image metadata changes', () => {
    const start = createProject('Chart', { id: 'project-1' });
    const image: ProjectImage = {
      id: 'image-1',
      kind: 'key',
      fileName: 'key.png',
      mimeType: 'image/png',
      size: 500,
      width: 50,
      height: 60,
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    const added = commit(start, createEmptyHistory(start.id), { type: 'addImage', image });
    const undone = requireResult(undoProject(added.project, added.history));

    expect(undone.project.images).toEqual([]);
    const redone = requireResult(redoProject(undone.project, undone.history));
    expect(redone.project.images).toEqual([image]);
  });
});
