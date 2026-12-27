import { describe, expect, it } from 'vitest';
import { createAppBuildInfo, formatAppVersion } from './build-info';

describe('app build info', () => {
  it('formats version and commit consistently', () => {
    expect(formatAppVersion('1.2.2', 'abc1234')).toBe('v1.2.2 · abc1234');
    expect(formatAppVersion('1.3.0-rc.1', 'abc1234-dirty')).toBe('v1.3.0-rc.1 · abc1234-dirty');
  });

  it('creates commit links only for clean matching GitHub commit URLs', () => {
    const commitUrl = 'https://github.com/Miayl/cs-fairy/commit/abc1234def5678';
    const buildInfo = createAppBuildInfo('1.2.2', 'abc1234', commitUrl);
    expect(buildInfo.commitUrl).toBe(commitUrl);
    expect(buildInfo.title).toBe('Version 1.2.2 · Commit abc1234');
    expect(createAppBuildInfo('1.2.2', 'abc1234-dirty', commitUrl).commitUrl).toBeNull();
    expect(createAppBuildInfo('1.2.2', 'local', commitUrl).commitUrl).toBeNull();
    expect(
      createAppBuildInfo('1.2.2', 'abc1234', 'https://github.com/Miayl/cs-fairy/commit/fffffff')
        .commitUrl,
    ).toBeNull();
    expect(createAppBuildInfo('1.2.2', 'abc1234', 'javascript:alert(1)').commitUrl).toBeNull();
  });
});
