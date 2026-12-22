import { describe, expect, it } from 'vitest';
import { transitionProject } from './actions';
import { createProject, type ProjectImage } from './model';

const baseProject = createProject('Chart', {
  id: 'project-1',
  now: new Date('2026-01-01T00:00:00.000Z'),
});

const chartImage: ProjectImage = {
  id: 'image-1',
  kind: 'chart',
  fileName: 'chart.png',
  mimeType: 'image/png',
  size: 1234,
  width: 100,
  height: 200,
  createdAt: '2026-01-01T00:00:00.000Z',
};

describe('transitionProject', () => {
  it('renames a project with trimmed input', () => {
    const transition = transitionProject(baseProject, {
      type: 'renameProject',
      name: '  New name  ',
    });

    expect(transition.project.name).toBe('New name');
    expect(transition.patches.length).toBeGreaterThan(0);
  });

  it('does not create a transition for an empty name', () => {
    const transition = transitionProject(baseProject, { type: 'renameProject', name: '   ' });

    expect(transition.patches).toHaveLength(0);
  });

  it('changes the active step', () => {
    const transition = transitionProject(baseProject, {
      type: 'setActiveStep',
      step: 'tracing',
    });

    expect(transition.project.activeStep).toBe('tracing');
  });

  it('adds and updates a thread', () => {
    const thread = {
      id: 'thread-1',
      stitchType: 'cross' as const,
      createdAt: '2026-01-01T00:00:00.000Z',
    };

    const added = transitionProject(baseProject, { type: 'addThread', thread });
    expect(added.project.threads).toEqual([thread]);

    const updated = transitionProject(added.project, {
      type: 'updateThread',
      threadId: 'thread-1',
      changes: { stitchType: 'threeQuarter', number: '  DMC 310 ' },
    });

    expect(updated.project.threads[0]).toMatchObject({
      stitchType: 'threeQuarter',
      number: 'DMC 310',
    });
  });

  it('clears a thread number when updated with an empty value', () => {
    const withThread = transitionProject(baseProject, {
      type: 'addThread',
      thread: {
        id: 'thread-1',
        stitchType: 'cross',
        number: '310',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    }).project;

    const updated = transitionProject(withThread, {
      type: 'updateThread',
      threadId: 'thread-1',
      changes: { number: '' },
    });

    expect(updated.project.threads[0].number).toBeUndefined();
  });

  it('ignores duplicate threads and unknown thread IDs', () => {
    const thread = {
      id: 'thread-1',
      stitchType: 'cross' as const,
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    const withThread = transitionProject(baseProject, { type: 'addThread', thread }).project;

    expect(transitionProject(withThread, { type: 'addThread', thread }).patches).toHaveLength(0);
    expect(
      transitionProject(withThread, {
        type: 'updateThread',
        threadId: 'missing',
        changes: { number: '1' },
      }).patches,
    ).toHaveLength(0);
  });

  it('removes a thread', () => {
    const withThread = transitionProject(baseProject, {
      type: 'addThread',
      thread: {
        id: 'thread-1',
        stitchType: 'cross',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    }).project;

    const removed = transitionProject(withThread, {
      type: 'removeThread',
      threadId: 'thread-1',
    });

    expect(removed.project.threads).toEqual([]);
  });

  it('adds and removes an image', () => {
    const withImage = transitionProject(baseProject, {
      type: 'addImage',
      image: chartImage,
    });

    expect(withImage.project.images).toEqual([chartImage]);

    const withoutImage = transitionProject(withImage.project, {
      type: 'removeImage',
      imageId: 'image-1',
    });

    expect(withoutImage.project.images).toEqual([]);
  });

  it('ignores duplicate images', () => {
    const withImage = transitionProject(baseProject, {
      type: 'addImage',
      image: chartImage,
    }).project;

    const duplicate = transitionProject(withImage, { type: 'addImage', image: chartImage });
    expect(duplicate.patches).toHaveLength(0);
  });

  it('changes the kind of an image', () => {
    const withImage = transitionProject(baseProject, {
      type: 'addImage',
      image: chartImage,
    }).project;

    const changed = transitionProject(withImage, {
      type: 'setImageKind',
      imageId: chartImage.id,
      kind: 'key',
    });

    expect(changed.project.images[0].kind).toBe('key');
    expect(
      transitionProject(changed.project, {
        type: 'setImageKind',
        imageId: chartImage.id,
        kind: 'key',
      }).patches,
    ).toHaveLength(0);
  });

  it('moves images within the project order', () => {
    const secondImage: ProjectImage = { ...chartImage, id: 'image-2', fileName: 'second.png' };
    const thirdImage: ProjectImage = { ...chartImage, id: 'image-3', fileName: 'third.png' };
    let project = transitionProject(baseProject, { type: 'addImage', image: chartImage }).project;
    project = transitionProject(project, { type: 'addImage', image: secondImage }).project;
    project = transitionProject(project, { type: 'addImage', image: thirdImage }).project;

    const movedUp = transitionProject(project, {
      type: 'moveImage',
      imageId: 'image-3',
      toIndex: 0,
    });
    expect(movedUp.project.images.map((image) => image.id)).toEqual([
      'image-3',
      'image-1',
      'image-2',
    ]);

    const movedDown = transitionProject(movedUp.project, {
      type: 'moveImage',
      imageId: 'image-3',
      toIndex: 2,
    });
    expect(movedDown.project.images.map((image) => image.id)).toEqual([
      'image-1',
      'image-2',
      'image-3',
    ]);
  });

  it('does nothing when moving an unknown image or to its current position', () => {
    const withImage = transitionProject(baseProject, {
      type: 'addImage',
      image: chartImage,
    }).project;

    expect(
      transitionProject(withImage, { type: 'moveImage', imageId: 'missing', toIndex: 0 }).patches,
    ).toHaveLength(0);
    expect(
      transitionProject(withImage, { type: 'moveImage', imageId: 'image-1', toIndex: 0 }).patches,
    ).toHaveLength(0);
  });
});
