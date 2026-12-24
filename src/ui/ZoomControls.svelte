<script lang="ts">
  import { t } from '../lib/i18n.svelte';
  import Icon from './Icon.svelte';
  import { MAX_ZOOM, MIN_ZOOM } from './zoom';

  interface Props {
    zoom: number;
    onZoomIn: () => void;
    onZoomOut: () => void;
    onReset: () => void;
  }

  let { zoom, onZoomIn, onZoomOut, onReset }: Props = $props();

  const zoomPercent = $derived(Math.round(zoom * 100));
</script>

<div class="zoom-controls">
  <button
    class="button button-small icon-button"
    type="button"
    onclick={onZoomOut}
    disabled={zoom <= MIN_ZOOM}
    aria-label={t('Verkleinern')}
    title={t('Verkleinern')}
  >
    <Icon name="minus" />
  </button>
  <span class="zoom-value" aria-live="polite">{zoomPercent} %</span>
  <button
    class="button button-small icon-button"
    type="button"
    onclick={onZoomIn}
    disabled={zoom >= MAX_ZOOM}
    aria-label={t('Vergrößern')}
    title={t('Vergrößern')}
  >
    <Icon name="plus" />
  </button>
  <button
    class="button button-small"
    type="button"
    onclick={onReset}
    disabled={zoom === MIN_ZOOM}
    title={t('Zoom zurücksetzen und Bild wieder ganz anzeigen')}
  >
    <Icon name="expand" />
    {t('Ansicht')}
  </button>
</div>

<style>
  .zoom-controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem;
  }

  .zoom-value {
    min-width: 3.5rem;
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
    font-variant-numeric: tabular-nums;
    text-align: center;
  }
</style>
