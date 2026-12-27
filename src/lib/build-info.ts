export interface AppBuildInfo {
  version: string;
  commit: string;
  commitUrl: string | null;
  label: string;
  title: string;
}

const GITHUB_COMMIT_URL_PATTERN =
  /^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/commit\/[0-9a-f]{7,40}$/;

export function formatAppVersion(version: string, commit: string): string {
  return `v${version} · ${commit}`;
}

export function createAppBuildInfo(version: string, commit: string, commitUrl = ''): AppBuildInfo {
  const linkedCommit = commitUrl.split('/').pop() ?? '';
  const safeCommitUrl =
    commit !== 'local' &&
    !commit.endsWith('-dirty') &&
    GITHUB_COMMIT_URL_PATTERN.test(commitUrl) &&
    linkedCommit.startsWith(commit)
      ? commitUrl
      : null;
  return {
    version,
    commit,
    commitUrl: safeCommitUrl,
    label: formatAppVersion(version, commit),
    title: `Version ${version} · Commit ${commit}`,
  };
}

export function getAppBuildInfo(): AppBuildInfo {
  const version =
    typeof __APP_VERSION__ === 'string' && __APP_VERSION__ ? __APP_VERSION__ : '0.0.0';
  const commit = typeof __APP_COMMIT__ === 'string' && __APP_COMMIT__ ? __APP_COMMIT__ : 'local';
  const commitUrl = typeof __APP_COMMIT_URL__ === 'string' ? __APP_COMMIT_URL__ : '';
  return createAppBuildInfo(version, commit, commitUrl);
}
