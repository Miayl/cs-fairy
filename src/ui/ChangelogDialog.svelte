<script lang="ts">
  import type { ChangelogCategoryId } from '../content/changelog';
  import { getAppBuildInfo } from '../lib/build-info';
  import { getChangelogReleases, getChangelogSections } from '../lib/changelog';
  import { getIntlLocale, getLocale, t } from '../lib/i18n.svelte';
  import Icon from './Icon.svelte';
  import ModalDialog from './ModalDialog.svelte';

  interface Props {
    onClose: () => void;
  }

  let { onClose }: Props = $props();

  const buildInfo = getAppBuildInfo();
  const releases = getChangelogReleases();
  const releasesUrl = 'https://github.com/Miayl/cs-fairy/releases';
  const locale = $derived(getLocale());
  const intlLocale = $derived(getIntlLocale());
  const dateFormatter = $derived(
    new Intl.DateTimeFormat(intlLocale, { dateStyle: 'medium', timeZone: 'UTC' }),
  );
  const releaseEntries = $derived(
    releases.map((release) => ({
      release,
      isCurrent: release.version === buildInfo.version,
      sections: getChangelogSections(release, locale),
    })),
  );
  const categoryLabelKeys: Record<ChangelogCategoryId, string> = {
    added: 'Neu',
    improved: 'Verbessert',
    fixed: 'Behoben',
  };

  function formatReleaseDate(date: string): string {
    return dateFormatter.format(new Date(`${date}T00:00:00Z`));
  }
</script>

<ModalDialog
  title={t('Was ist neu?')}
  subtitle={t('Änderungen in aktuellen und früheren Versionen.')}
  class="changelog-dialog"
  {onClose}
>
  <div class="changelog-list">
    {#each releaseEntries as { release, isCurrent, sections }, index (release.version)}
      <details
        class={isCurrent ? 'release-card current' : 'release-card'}
        open={isCurrent || index === 0}
      >
        <summary class="release-summary">
          <span class="release-title">
            <span class="release-version">v{release.version}</span>
            {#if isCurrent}
              <span class="release-badge">{t('Diese Version')}</span>
            {/if}
          </span>
          <time class="release-date" datetime={release.date}>{formatReleaseDate(release.date)}</time>
        </summary>
        <div class="release-body">
          {#each sections as section (section.category)}
            <section class="change-group category-{section.category}">
              <h3>{t(categoryLabelKeys[section.category])}</h3>
              <ul>
                {#each section.items as item (item)}
                  <li>{item}</li>
                {/each}
              </ul>
            </section>
          {/each}
        </div>
      </details>
    {/each}
  </div>
  {#snippet footer()}
    <span class="modal-footer-start changelog-build-info">
      {#if buildInfo.commitUrl}
        <a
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
        {buildInfo.label}
      {/if}
    </span>
    <a class="button" href={releasesUrl} target="_blank" rel="noopener noreferrer">
      <Icon name="github" />
      {t('Alle Releases auf GitHub')}
    </a>
    <button class="button button-primary" type="button" onclick={onClose} data-autofocus>
      {t('Schließen')}
    </button>
  {/snippet}
</ModalDialog>

<style>
  .changelog-list {
    display: grid;
    gap: var(--space-3);
  }

  .release-card {
    overflow: hidden;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-bg);
  }

  .release-card.current {
    border-color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 7%, var(--color-bg));
  }

  .release-summary {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2) var(--space-3);
    padding: var(--space-3) var(--space-4);
    cursor: pointer;
    list-style: none;
  }

  .release-summary::-webkit-details-marker {
    display: none;
  }

  .release-summary:hover {
    background: color-mix(in srgb, var(--color-text) 5%, transparent);
  }

  .release-summary:focus-visible {
    outline: 2px solid var(--color-accent);
    outline-offset: -2px;
  }

  .release-title {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
  }

  .release-version {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .release-version::before {
    display: inline-block;
    content: '▸';
    color: var(--color-text-muted);
    transition: transform 120ms ease;
  }

  .release-card[open] .release-version::before {
    transform: rotate(90deg);
  }

  .release-badge {
    padding: 0.1rem 0.45rem;
    border: 1px solid color-mix(in srgb, var(--color-accent) 45%, var(--color-border));
    border-radius: 999px;
    background: color-mix(in srgb, var(--color-accent) 14%, transparent);
    color: var(--color-accent);
    font-size: var(--font-size-xs);
    font-weight: 700;
    white-space: nowrap;
  }

  .release-date {
    color: var(--color-text-muted);
    font-size: var(--font-size-xs);
    white-space: nowrap;
  }

  .release-body {
    display: grid;
    gap: var(--space-3);
    padding: 0 var(--space-4) var(--space-4);
  }

  .change-group {
    display: grid;
    gap: var(--space-1);
  }

  .change-group h3 {
    margin: 0;
    color: var(--color-text-muted);
    font-size: var(--font-size-xs);
    font-weight: 700;
    letter-spacing: 0.03em;
    text-transform: uppercase;
  }

  .change-group ul {
    display: grid;
    gap: var(--space-1);
    margin: 0;
    padding-left: 1.2rem;
  }

  .change-group li {
    overflow-wrap: anywhere;
  }

  .changelog-build-info {
    overflow-wrap: anywhere;
  }

  .changelog-build-info a {
    color: inherit;
    text-decoration: underline dotted;
    text-underline-offset: 0.18em;
  }

  .changelog-build-info a:hover,
  .changelog-build-info a:focus-visible {
    color: var(--color-accent);
  }
</style>
