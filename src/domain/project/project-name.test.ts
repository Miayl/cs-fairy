import { describe, expect, it } from 'vitest';
import { isProjectNameTaken, makeUniqueProjectName, projectNameKey } from './project-name';

describe('project names', () => {
  it('normalizes keys case-insensitively and trimmed', () => {
    expect(projectNameKey('  Mein Projekt  ')).toBe('mein projekt');
    expect(projectNameKey('MEIN PROJEKT')).toBe('mein projekt');
  });

  it('detects taken names with an optional excluded project', () => {
    const projects = [
      { id: 'one', name: 'Mein Projekt' },
      { id: 'two', name: 'Zweites' },
    ];
    expect(isProjectNameTaken(projects, '  mein projekt ')).toBe(true);
    expect(isProjectNameTaken(projects, 'Neu')).toBe(false);
    expect(isProjectNameTaken(projects, 'Mein Projekt', 'one')).toBe(false);
    expect(isProjectNameTaken(projects, 'Zweites', 'one')).toBe(true);
  });

  it('returns the trimmed name when it is still available', () => {
    expect(makeUniqueProjectName('  Neues Projekt  ', ['Anderes'])).toBe('Neues Projekt');
    expect(makeUniqueProjectName('Projekt (2)', ['Projekt'])).toBe('Projekt (2)');
  });

  it('appends (2), (3), ... when a name is already taken', () => {
    expect(makeUniqueProjectName('Projekt', ['Projekt'])).toBe('Projekt (2)');
    expect(makeUniqueProjectName('Projekt', ['Projekt', 'Projekt (2)'])).toBe('Projekt (3)');
    expect(makeUniqueProjectName('projekt', ['PROJEKT', 'projekt (2)'])).toBe('projekt (3)');
    expect(makeUniqueProjectName('Projekt', ['Projekt', 'Projekt (3)'])).toBe('Projekt (4)');
    expect(
      makeUniqueProjectName('Projekt', ['Projekt', 'Projekt (2)', 'Projekt (3)', 'Projekt (4)']),
    ).toBe('Projekt (5)');
  });

  it('continues an existing suffix instead of nesting it', () => {
    expect(makeUniqueProjectName('Projekt (2)', ['Projekt', 'Projekt (2)'])).toBe('Projekt (3)');
    expect(makeUniqueProjectName('Projekt (2)', ['Projekt (2)'])).toBe('Projekt (3)');
    expect(makeUniqueProjectName('Projekt (4)', ['Projekt (4)', 'Projekt (5)'])).toBe(
      'Projekt (6)',
    );
  });
});
