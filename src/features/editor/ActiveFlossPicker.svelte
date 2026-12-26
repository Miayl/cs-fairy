<script lang="ts">
  import {
    formatFlossStrandCounts,
    getFlossBrandLabel,
    getFlossIconText,
    getFlossNumberLabel,
    getStitchTypeLabel,
    type Floss,
  } from '../../domain/project/model';
  import { t } from '../../lib/i18n.svelte';
  import FlossColorSwatch from '../../ui/FlossColorSwatch.svelte';
  import Icon from '../../ui/Icon.svelte';
  import ModalDialog from '../../ui/ModalDialog.svelte';
  import StitchSymbolSvg from '../../ui/StitchSymbolSvg.svelte';

  interface Props {
    flosses: Floss[];
    activeFlossId: string | null;
    onSelect: (flossId: string) => void;
  }

  let { flosses, activeFlossId, onSelect }: Props = $props();

  let open = $state(false);
  let query = $state('');

  const filteredFlosses = $derived.by(() => {
    const tokens = query
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter((token) => token.length > 0);
    if (tokens.length === 0) return flosses;
    return flosses.filter((floss) => {
      const haystack = [
        getFlossNumberLabel(floss),
        getStitchTypeLabel(floss.stitchType),
        getFlossBrandLabel(floss.brand),
        formatFlossStrandCounts(floss),
      ]
        .join(' ')
        .toLowerCase();
      return tokens.every((token) => haystack.includes(token));
    });
  });

  function openPicker(): void {
    query = '';
    open = true;
  }

  function chooseFloss(flossId: string): void {
    onSelect(flossId);
    open = false;
  }
</script>

{#if flosses.length > 0}
  <div class="active-floss-picker">
    <button
      class="button button-small"
      type="button"
      onclick={openPicker}
      aria-label={activeFlossId ? t('Aktives Garn wechseln') : t('Garn auswählen')}
      title={activeFlossId ? t('Aktives Garn wechseln') : t('Garn auswählen')}
    >
      <Icon name="shapes" />
      {activeFlossId ? t('Garn wechseln') : t('Garn auswählen')}
    </button>
  </div>
{/if}

{#if open}
  <ModalDialog title={t('Garn wechseln')} class="active-floss-picker-dialog" onClose={() => (open = false)}>
    <div class="picker-body">
      <label class="field-label">
        {t('Suche')}
        <input
          class="input"
          type="search"
          placeholder={t('Nummer, Stichart oder Marke')}
          autocomplete="off"
          bind:value={query}
        />
      </label>
      {#if filteredFlosses.length === 0}
        <p class="empty-state">{t('Keine passenden Garne.')}</p>
      {:else}
        <ul class="picker-list">
          {#each filteredFlosses as floss (floss.id)}
            <li>
              <button
                class={floss.id === activeFlossId ? 'picker-item active' : 'picker-item'}
                type="button"
                aria-pressed={floss.id === activeFlossId}
                onclick={() => chooseFloss(floss.id)}
              >
                <span class="picker-icon" aria-hidden="true">
                  {#if floss.symbolId}
                    <StitchSymbolSvg symbolId={floss.symbolId} class="picker-vector-icon" />
                  {:else if floss.symbolColor}
                    <FlossColorSwatch color={floss.symbolColor} />
                  {:else if floss.symbolIcon}
                    <img class="picker-symbol-icon" src={floss.symbolIcon} alt="" />
                  {:else}
                    {getFlossIconText(floss)}
                  {/if}
                </span>
                <span class="picker-item-text">
                  <strong>{getFlossNumberLabel(floss) || t('Ohne Nummer')}</strong>
                  <span>
                    {getStitchTypeLabel(floss.stitchType)} · {getFlossBrandLabel(floss.brand)} ·
                    {formatFlossStrandCounts(floss)}
                  </span>
                </span>
                {#if floss.id === activeFlossId}
                  <span class="picker-check" aria-hidden="true"><Icon name="check" /></span>
                {/if}
              </button>
            </li>
          {/each}
        </ul>
      {/if}
    </div>
  </ModalDialog>
{/if}

<style>
  .active-floss-picker {
    display: none;
  }

  @media (max-width: 1100px), (pointer: coarse) {
    .active-floss-picker {
      display: inline-flex;
      flex: 0 0 auto;
    }
  }

  .picker-body {
    display: grid;
    gap: var(--space-3);
  }

  .picker-list {
    display: grid;
    gap: 0.4rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .picker-item {
    display: flex;
    align-items: center;
    gap: 0.65rem;
    width: 100%;
    min-height: 2.75rem;
    padding: 0.45rem 0.55rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-bg);
    color: var(--color-text);
    text-align: left;
    cursor: pointer;
  }

  .picker-item:hover {
    background: var(--color-surface-muted);
  }

  .picker-item.active {
    border-color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 14%, var(--color-bg));
  }

  .picker-item:focus-visible {
    outline: 2px solid var(--color-accent);
    outline-offset: 2px;
  }

  .picker-icon {
    display: inline-grid;
    flex: 0 0 auto;
    width: 2.1rem;
    height: 2.1rem;
    place-content: center;
    overflow: hidden;
    border: 1px solid var(--color-border);
    border-radius: 0.4rem;
    background: var(--color-surface);
    color: var(--color-accent);
    font-size: var(--font-size-xs);
    font-weight: 700;
  }

  .picker-icon img,
  .picker-icon :global(.picker-vector-icon),
  .picker-icon :global(.floss-color-swatch) {
    width: 1.6rem;
    height: 1.6rem;
  }

  .picker-icon img {
    object-fit: cover;
  }

  .picker-item-text {
    display: grid;
    flex: 1 1 auto;
    gap: 0.1rem;
    min-width: 0;
    font-size: var(--font-size-sm);
  }

  .picker-item-text strong {
    overflow-wrap: anywhere;
  }

  .picker-item-text span {
    color: var(--color-text-muted);
    font-size: var(--font-size-xs);
  }

  .picker-check {
    display: inline-grid;
    flex: 0 0 auto;
    place-content: center;
    color: var(--color-accent);
  }

  .empty-state {
    margin: 0;
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
  }
</style>
