<script lang="ts">
  import { t } from '../../lib/i18n.svelte';
  import Icon from '../../ui/Icon.svelte';

  interface Props {
    coloredCharts: boolean;
    manual: boolean;
    onSetColoredCharts: (colored: boolean) => void;
    onResetColoredCharts?: () => Promise<void> | void;
    hasImages?: boolean;
    variant?: 'inline' | 'compact';
  }

  let {
    coloredCharts,
    manual,
    onSetColoredCharts,
    onResetColoredCharts,
    hasImages = true,
    variant = 'inline',
  }: Props = $props();

  let resetting = $state(false);

  function handleChange(event: Event): void {
    const select = event.currentTarget as HTMLSelectElement;
    onSetColoredCharts(select.value === 'colored');
  }

  async function handleReset(): Promise<void> {
    if (!onResetColoredCharts || resetting) return;
    resetting = true;
    try {
      await onResetColoredCharts();
    } finally {
      resetting = false;
    }
  }
</script>

<div class={`chart-color-setting ${variant}`}>
  <div class="chart-color-controls">
    <label class="field-label chart-color-label">
      <span>{t('Chartfarben')}</span>
      <select
        class="input"
        aria-label={t('Chartfarben')}
        value={coloredCharts ? 'colored' : 'monochrome'}
        disabled={resetting}
        onchange={handleChange}
      >
        <option value="monochrome">{t('Schwarzweiß')}</option>
        <option value="colored">{t('Bunt')}</option>
      </select>
    </label>
    {#if manual && onResetColoredCharts}
      <button
        class="button button-small"
        type="button"
        disabled={resetting}
        onclick={handleReset}
        title={t('Automatische Erkennung der Chartfarben erneut ausführen')}
      >
        <Icon name="rotate-ccw" />
        {resetting ? t('Automatik wird geprüft …') : t('Auf Automatik zurücksetzen')}
      </button>
    {/if}
  </div>
  <div class="chart-color-status">
    {#if !hasImages && !manual}
      <span class="chart-color-pending" role="status" aria-live="polite">
        {t('Noch keine Stickvorlage – Chartfarben werden nach dem ersten Import automatisch erkannt.')}
      </span>
    {:else}
      <span
        class={`chart-color-mode ${manual ? 'manual' : 'auto'} ${coloredCharts ? 'colored' : 'monochrome'}`}
        role="status"
        aria-live="polite"
      >
        {manual ? t('Manuell gewählt') : t('Automatisch erkannt')}:
        {coloredCharts ? t('Bunt') : t('Schwarzweiß')}
      </span>
    {/if}
    <span class="chart-color-hint">
      {t('Steuert die Kandidatensuche und die farbige Hervorhebung in Zuordnung und Markieren.')}
    </span>
  </div>
</div>

<style>
  .chart-color-setting {
    display: grid;
    gap: 0.4rem;
    min-width: 0;
  }

  .chart-color-setting.inline {
    max-width: 36rem;
  }

  .chart-color-controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 0.45rem 0.6rem;
  }

  .chart-color-setting.compact .chart-color-controls {
    justify-content: flex-start;
  }

  .chart-color-label {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem;
    min-width: 0;
    white-space: nowrap;
  }

  .chart-color-label .input {
    width: auto;
    min-width: 8.5rem;
  }

  .chart-color-setting.compact .chart-color-label .input {
    min-width: 7.5rem;
  }

  .chart-color-status {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 0.3rem 0.5rem;
    margin: 0;
    color: var(--color-text-muted);
    font-size: var(--font-size-xs);
    line-height: 1.35;
  }

  .chart-color-setting.compact .chart-color-status {
    justify-content: flex-start;
  }

  .chart-color-mode {
    display: inline-flex;
    align-items: center;
    padding: 0.12rem 0.45rem;
    border: 1px solid var(--color-border);
    border-radius: 999px;
    background: var(--color-surface-muted);
    color: var(--color-text);
    font-weight: 600;
    white-space: nowrap;
  }

  .chart-color-mode.auto.colored {
    border-color: color-mix(in srgb, var(--color-accent) 45%, var(--color-border));
    background: color-mix(in srgb, var(--color-accent) 12%, var(--color-surface));
  }

  .chart-color-mode.manual {
    border-color: var(--color-warning-border);
    background: var(--color-warning-surface);
    color: var(--color-warning);
  }

  .chart-color-pending {
    color: var(--color-text-muted);
    font-size: var(--font-size-xs);
  }

  .chart-color-hint {
    min-width: 0;
  }
</style>
