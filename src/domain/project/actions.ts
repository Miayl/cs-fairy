import { type Draft, enablePatches, type Patch, produceWithPatches } from 'immer';
import {
  type ImageKind,
  normalizeProjectName,
  normalizeThreadNumber,
  type Project,
  type ProjectImage,
  type ProjectStep,
  type StitchTypeId,
  type Thread,
} from './model';

enablePatches();

export interface ThreadChanges {
  stitchType?: StitchTypeId;
  number?: string;
}

export type ProjectAction =
  | { type: 'renameProject'; name: string }
  | { type: 'setActiveStep'; step: ProjectStep }
  | { type: 'addThread'; thread: Thread }
  | { type: 'updateThread'; threadId: string; changes: ThreadChanges }
  | { type: 'removeThread'; threadId: string }
  | { type: 'addImage'; image: ProjectImage }
  | { type: 'removeImage'; imageId: string }
  | { type: 'setImageKind'; imageId: string; kind: ImageKind }
  | { type: 'moveImage'; imageId: string; toIndex: number };

export interface ProjectTransition {
  project: Project;
  patches: Patch[];
  inversePatches: Patch[];
}

export function applyProjectAction(draft: Draft<Project>, action: ProjectAction): void {
  switch (action.type) {
    case 'renameProject': {
      const name = normalizeProjectName(action.name);
      if (name) {
        draft.name = name;
      }
      break;
    }
    case 'setActiveStep': {
      draft.activeStep = action.step;
      break;
    }
    case 'addThread': {
      if (draft.threads.some((thread) => thread.id === action.thread.id)) return;
      draft.threads.push(action.thread);
      break;
    }
    case 'updateThread': {
      const thread = draft.threads.find((candidate) => candidate.id === action.threadId);
      if (!thread) return;

      if (action.changes.stitchType !== undefined) {
        thread.stitchType = action.changes.stitchType;
      }

      if ('number' in action.changes) {
        const number = normalizeThreadNumber(action.changes.number);
        if (number === undefined) {
          delete thread.number;
        } else {
          thread.number = number;
        }
      }
      break;
    }
    case 'removeThread': {
      const index = draft.threads.findIndex((thread) => thread.id === action.threadId);
      if (index >= 0) {
        draft.threads.splice(index, 1);
      }
      break;
    }
    case 'addImage': {
      if (draft.images.some((image) => image.id === action.image.id)) return;
      draft.images.push(action.image);
      break;
    }
    case 'removeImage': {
      const index = draft.images.findIndex((image) => image.id === action.imageId);
      if (index >= 0) {
        draft.images.splice(index, 1);
      }
      break;
    }
    case 'setImageKind': {
      const image = draft.images.find((candidate) => candidate.id === action.imageId);
      if (!image || image.kind === action.kind) return;
      image.kind = action.kind;
      break;
    }
    case 'moveImage': {
      const fromIndex = draft.images.findIndex((image) => image.id === action.imageId);
      if (fromIndex < 0) return;

      const toIndex = Math.max(0, Math.min(action.toIndex, draft.images.length - 1));
      if (fromIndex === toIndex) return;

      const [image] = draft.images.splice(fromIndex, 1);
      draft.images.splice(toIndex, 0, image);
      break;
    }
  }
}

export function transitionProject(project: Project, action: ProjectAction): ProjectTransition {
  const [nextProject, patches, inversePatches] = produceWithPatches(project, (draft) => {
    applyProjectAction(draft, action);
  });

  return {
    project: nextProject as Project,
    patches: patches as Patch[],
    inversePatches: inversePatches as Patch[],
  };
}
