<script lang="ts">
  import { getAppBuildInfo } from '../lib/build-info';
  import { t } from '../lib/i18n.svelte';

  const buildInfo = getAppBuildInfo();
</script>

{#if buildInfo.commitUrl}
  <a
    class="app-version app-version-link"
    href={buildInfo.commitUrl}
    target="_blank"
    rel="noopener noreferrer"
    title={t('Version {version} · Commit {commit} auf GitHub öffnen', {
      version: buildInfo.version,
      commit: buildInfo.commit,
    })}
  >
    {buildInfo.label}
  </a>
{:else}
  <span class="app-version" title={buildInfo.title}>{buildInfo.label}</span>
{/if}

<style>
  .app-version {
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
    font-variant-numeric: tabular-nums;
    overflow-wrap: anywhere;
    text-align: center;
  }

  .app-version-link {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 2.75rem;
    padding: 0.25rem 0.4rem;
    border-radius: var(--radius-sm);
    text-decoration: underline dotted;
    text-underline-offset: 0.18em;
  }

  .app-version-link:hover,
  .app-version-link:focus-visible {
    color: var(--color-accent);
    text-decoration: underline;
  }
</style>
