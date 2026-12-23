import { normalizeProjectName } from './model';

export function projectNameKey(name: string): string {
  return normalizeProjectName(name).toLocaleLowerCase('de-DE');
}

export function isProjectNameTaken(
  projects: ReadonlyArray<{ id: string; name: string }>,
  name: string,
  excludeProjectId?: string,
): boolean {
  const key = projectNameKey(name);
  return projects.some(
    (project) => project.id !== excludeProjectId && projectNameKey(project.name) === key,
  );
}

const COPY_SUFFIX_PATTERN = /^(.*?)\s*\((\d+)\)$/u;

export function makeUniqueProjectName(
  desiredName: string,
  existingNames: Iterable<string>,
): string {
  const desired = normalizeProjectName(desiredName);
  const existing = Array.from(existingNames, normalizeProjectName);
  const takenKeys = new Set(existing.map(projectNameKey));
  if (!takenKeys.has(projectNameKey(desired))) return desired;

  const match = desired.match(COPY_SUFFIX_PATTERN);
  const base = match?.[1]?.trim() || desired;
  const baseKey = projectNameKey(base);
  let highestSuffix = 1;
  for (const name of existing) {
    if (projectNameKey(name) === baseKey) {
      highestSuffix = Math.max(highestSuffix, 1);
      continue;
    }
    const suffixMatch = name.match(COPY_SUFFIX_PATTERN);
    if (!suffixMatch || projectNameKey(suffixMatch[1] ?? '') !== baseKey) continue;
    const suffix = Number(suffixMatch[2]);
    if (Number.isInteger(suffix) && suffix > highestSuffix) {
      highestSuffix = suffix;
    }
  }

  let nextSuffix = Math.max(highestSuffix + 1, 2);
  let candidate = `${base} (${nextSuffix})`;
  while (takenKeys.has(projectNameKey(candidate))) {
    nextSuffix += 1;
    candidate = `${base} (${nextSuffix})`;
  }
  return candidate;
}
