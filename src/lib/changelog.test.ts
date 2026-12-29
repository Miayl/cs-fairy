import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CHANGELOG_CATEGORIES,
  CHANGELOG_RELEASES,
  type ChangelogCategoryId,
} from '../content/changelog';
import {
  CHANGELOG_SEEN_VERSION_KEY,
  getChangelogSections,
  hasUnseenChangelog,
  markChangelogSeen,
} from './changelog';

const { version: packageVersion } = JSON.parse(
  readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
) as { version: string };

function compareVersions(left: string, right: string): number {
  const leftParts = left.split('-')[0]?.split('.').map(Number) ?? [];
  const rightParts = right.split('-')[0]?.split('.').map(Number) ?? [];
  for (let index = 0; index < 3; index += 1) {
    const difference = (leftParts[index] ?? 0) - (rightParts[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

function installStorage() {
  const values = new Map<string, string>();
  const storage = {
    getItem: vi.fn((key: string) => values.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => {
      values.set(key, String(value));
    }),
    removeItem: vi.fn((key: string) => {
      values.delete(key);
    }),
  };
  vi.stubGlobal('localStorage', storage);
  return { values, storage };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('changelog data', () => {
  it('contains a complete, ordered entry for every release and current version', () => {
    expect(CHANGELOG_RELEASES.length).toBeGreaterThan(0);
    expect(CHANGELOG_RELEASES[0]?.version).toBe(packageVersion);

    const versions = new Set<string>();
    for (const release of CHANGELOG_RELEASES) {
      expect(versions.has(release.version)).toBe(false);
      versions.add(release.version);
      expect(release.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(Number.isNaN(Date.parse(`${release.date}T00:00:00Z`))).toBe(false);

      for (const locale of ['en', 'de'] as const) {
        const changes = release.changes[locale];
        const sections = getChangelogSections(release, locale);
        expect(sections.length).toBeGreaterThan(0);
        const presentCategories = sections.map((section) => section.category);
        expect(presentCategories).toEqual(
          CHANGELOG_CATEGORIES.filter((category) =>
            Boolean(changes[category as ChangelogCategoryId]?.length),
          ),
        );
        for (const section of sections) {
          expect(section.items.length).toBeGreaterThan(0);
          for (const item of section.items) {
            expect(item.trim()).toBe(item);
            expect(item.length).toBeGreaterThan(0);
          }
        }
      }
    }

    for (let index = 1; index < CHANGELOG_RELEASES.length; index += 1) {
      const newer = CHANGELOG_RELEASES[index - 1];
      const older = CHANGELOG_RELEASES[index];
      expect(
        newer && older && compareVersions(newer.version, older.version),
      ).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('changelog seen state', () => {
  it('marks changes unseen only after a previously stored different version', () => {
    const { values } = installStorage();
    expect(hasUnseenChangelog('1.5.0')).toBe(false);

    markChangelogSeen('1.4.1');
    expect(values.get(CHANGELOG_SEEN_VERSION_KEY)).toBe('1.4.1');
    expect(hasUnseenChangelog('1.5.0')).toBe(true);

    markChangelogSeen(' 1.5.0 ');
    expect(values.get(CHANGELOG_SEEN_VERSION_KEY)).toBe('1.5.0');
    expect(hasUnseenChangelog('1.5.0')).toBe(false);
    expect(hasUnseenChangelog('9.9.9')).toBe(false);
  });

  it('handles missing version, empty values and unavailable storage', () => {
    installStorage();
    expect(hasUnseenChangelog('')).toBe(false);
    expect(hasUnseenChangelog('0.0.0-unknown')).toBe(false);
    markChangelogSeen('   ');
    expect(hasUnseenChangelog('1.5.0')).toBe(false);

    vi.stubGlobal('localStorage', undefined);
    expect(hasUnseenChangelog('1.5.0')).toBe(false);
    expect(() => markChangelogSeen('1.5.0')).not.toThrow();
  });
});
