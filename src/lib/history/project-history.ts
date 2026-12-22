import { applyPatches, enablePatches, type Patch } from 'immer';
import { createId } from '../../domain/id';
import type { Project } from '../../domain/project/model';

enablePatches();

export interface HistoryEntry {
  id: string;
  label: string;
  patches: Patch[];
  inversePatches: Patch[];
  createdAt: string;
}

export interface ProjectHistory {
  projectId: string;
  past: HistoryEntry[];
  future: HistoryEntry[];
}

export interface HistoryOperationResult {
  project: Project;
  history: ProjectHistory;
}

export interface CreateHistoryEntryOptions {
  id?: string;
  now?: Date;
}

export function createEmptyHistory(projectId: string): ProjectHistory {
  return {
    projectId,
    past: [],
    future: [],
  };
}

export function createHistoryEntry(
  label: string,
  patches: Patch[],
  inversePatches: Patch[],
  options: CreateHistoryEntryOptions = {},
): HistoryEntry {
  return {
    id: options.id ?? createId(),
    label,
    patches,
    inversePatches,
    createdAt: (options.now ?? new Date()).toISOString(),
  };
}

export function recordHistoryEntry(history: ProjectHistory, entry: HistoryEntry): ProjectHistory {
  return {
    ...history,
    past: [...history.past, entry],
    future: [],
  };
}

export function undoProject(
  project: Project,
  history: ProjectHistory,
): HistoryOperationResult | null {
  const entry = history.past.at(-1);
  if (!entry) return null;

  return {
    project: applyPatches(project, entry.inversePatches),
    history: {
      ...history,
      past: history.past.slice(0, -1),
      future: [...history.future, entry],
    },
  };
}

export function redoProject(
  project: Project,
  history: ProjectHistory,
): HistoryOperationResult | null {
  const entry = history.future.at(-1);
  if (!entry) return null;

  return {
    project: applyPatches(project, entry.patches),
    history: {
      ...history,
      past: [...history.past, entry],
      future: history.future.slice(0, -1),
    },
  };
}
