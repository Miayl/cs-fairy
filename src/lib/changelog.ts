import {
  CHANGELOG_CATEGORIES,
  CHANGELOG_RELEASES,
  type ChangelogCategoryId,
  type ChangelogLocale,
  type ChangelogRelease,
} from '../content/changelog';
import { readLocalStorage, writeLocalStorage } from './storage/local-storage';

export const CHANGELOG_SEEN_VERSION_KEY = 'cs-fairy.changelog.seen-version';

export interface ChangelogSection {
  category: ChangelogCategoryId;
  items: readonly string[];
}

export function getChangelogReleases(): readonly ChangelogRelease[] {
  return CHANGELOG_RELEASES;
}

export function getChangelogRelease(version: string): ChangelogRelease | undefined {
  return CHANGELOG_RELEASES.find((release) => release.version === version);
}

export function getChangelogSections(
  release: ChangelogRelease,
  locale: ChangelogLocale,
): ChangelogSection[] {
  const changes = release.changes[locale];
  return CHANGELOG_CATEGORIES.flatMap((category) => {
    const items = changes[category];
    return items && items.length > 0 ? [{ category, items }] : [];
  });
}

export function hasUnseenChangelog(version: string): boolean {
  if (!getChangelogRelease(version)) return false;
  const seenVersion = readLocalStorage(CHANGELOG_SEEN_VERSION_KEY)?.trim();
  return Boolean(seenVersion) && seenVersion !== version;
}

export function markChangelogSeen(version: string): void {
  const trimmed = version.trim();
  if (!trimmed) return;
  writeLocalStorage(CHANGELOG_SEEN_VERSION_KEY, trimmed);
}
