<script lang="ts">
  import { getAppBuildInfo } from '../lib/build-info';
  import { hasUnseenChangelog, markChangelogSeen } from '../lib/changelog';
  import { t } from '../lib/i18n.svelte';
  import ChangelogDialog from './ChangelogDialog.svelte';
  import Icon from './Icon.svelte';

  const buildInfo = getAppBuildInfo();
  let changelogOpen = $state(false);
  let hasUnseenChanges = $state(hasUnseenChangelog(buildInfo.version));

  function versionButtonLabel(): string {
    const key = hasUnseenChanges
      ? 'Version {version} · Commit {commit} – neue Änderungen anzeigen'
      : 'Version {version} · Commit {commit} – Änderungen anzeigen';
    return t(key, { version: buildInfo.version, commit: buildInfo.commit });
  }

  function openChangelog(): void {
    hasUnseenChanges = false;
    markChangelogSeen(buildInfo.version);
    changelogOpen = true;
  }
</script>

<button
  class="app-version app-version-button"
  type="button"
  onclick={openChangelog}
  title={versionButtonLabel()}
  aria-label={versionButtonLabel()}
  aria-haspopup="dialog"
>
  <Icon name="info" />
  <span class="app-version-label">{buildInfo.label}</span>
  {#if hasUnseenChanges}
    <span class="app-version-new-dot" aria-hidden="true"></span>
  {/if}
</button>

{#if changelogOpen}
  <ChangelogDialog onClose={() => (changelogOpen = false)} />
{/if}

<style>
  .app-version {
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
    font-variant-numeric: tabular-nums;
    overflow-wrap: anywhere;
    text-align: center;
  }

  .app-version-button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.35rem;
    min-height: 2.75rem;
    padding: 0.25rem 0.4rem;
    border: 1px solid transparent;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--color-text-muted);
  }

  .app-version-button:hover,
  .app-version-button:focus-visible {
    color: var(--color-accent);
  }

  .app-version-label {
    text-decoration: underline dotted;
    text-underline-offset: 0.18em;
  }

  .app-version-button:hover .app-version-label,
  .app-version-button:focus-visible .app-version-label {
    text-decoration: underline;
  }

  .app-version-new-dot {
    flex: 0 0 auto;
    width: 0.5rem;
    height: 0.5rem;
    border-radius: 50%;
    background: var(--color-accent);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--color-accent) 25%, transparent);
  }
</style>
