<script lang="ts">
  import {
    type Floss,
    getFlossIconText,
    getFlossNumberLabel,
    getStitchTypeLabel,
  } from '../../domain/project/model';
  import { t } from '../../lib/i18n.svelte';
  import FlossColorSwatch from '../../ui/FlossColorSwatch.svelte';
  import StitchSymbolSvg from '../../ui/StitchSymbolSvg.svelte';
  import StrandCount from './StrandCount.svelte';

  interface Props {
    floss: Floss;
  }

  let { floss }: Props = $props();

  const details = $derived(
    [getStitchTypeLabel(floss.stitchType), getFlossNumberLabel(floss)]
      .filter((part) => part.length > 0)
      .join(' · '),
  );
</script>

<span class="active-floss-badge">
  <span class="active-floss-icon" aria-hidden="true">
    {#if floss.symbolId}
      <StitchSymbolSvg symbolId={floss.symbolId} class="active-floss-vector" />
    {:else if floss.symbolColor}
      <FlossColorSwatch color={floss.symbolColor} />
    {:else if floss.symbolIcon}
      <img src={floss.symbolIcon} alt="" />
    {:else}
      {getFlossIconText(floss)}
    {/if}
  </span>
  <span class="active-floss-text">
    <span>{t('Aktives Garn:')}</span>
    <strong>
      {details}{#if details}{' · '}{/if}<StrandCount count={floss.count} />{#if floss.number2 && floss.count2 !== undefined}
        + <StrandCount count={floss.count2} />{/if}
    </strong>
  </span>
</span>

<style>
  .active-floss-badge {
    display: inline-flex;
    align-items: center;
    gap: 0.55rem;
    min-width: 0;
    line-height: 1.3;
  }

  .active-floss-icon {
    display: inline-grid;
    flex: 0 0 auto;
    width: 2.15rem;
    height: 2.15rem;
    place-content: center;
    overflow: hidden;
    border: 1px solid var(--color-border);
    border-radius: 0.4rem;
    background: var(--color-surface);
    color: var(--color-accent);
    font-size: var(--font-size-xs);
    font-weight: 700;
  }

  .active-floss-icon img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .active-floss-icon :global(.active-floss-vector) {
    width: 1.7rem;
    height: 1.7rem;
    color: var(--color-text);
  }

  .active-floss-text {
    display: grid;
    gap: 0.05rem;
    min-width: 0;
  }

  .active-floss-text > span {
    color: var(--color-text-muted);
  }

  .active-floss-text strong {
    color: var(--color-text);
    overflow-wrap: anywhere;
  }
</style>
