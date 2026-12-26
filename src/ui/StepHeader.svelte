<script lang="ts">
  import type { Snippet } from 'svelte';

  interface Props {
    headingId: string;
    title: string;
    hint?: string;
    hintClass?: string;
    actions?: Snippet;
  }

  let { headingId, title, hint, hintClass = '', actions }: Props = $props();
</script>

<header class="step-header">
  <div class="step-header-text">
    <h2 id={headingId}>{title}</h2>
    {#if hint}
      <p class={`hint step-header-hint ${hintClass}`.trim()}>{hint}</p>
    {/if}
  </div>
  {#if actions}
    <div class="step-header-actions">{@render actions()}</div>
  {/if}
</header>

<style>
  .step-header {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: var(--space-2) var(--space-3);
  }

  .step-header-text {
    flex: 1 1 18rem;
    min-width: 0;
  }

  .step-header h2 {
    margin: 0;
    font-size: var(--font-size-xl);
    line-height: 1.2;
  }

  .step-header-hint {
    margin: 0.3rem 0 0;
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
    line-height: 1.4;
  }

  .step-header-actions {
    display: flex;
    flex: 0 0 auto;
    flex-wrap: wrap;
    gap: var(--space-2);
  }

  .step-header-actions :global(.button) {
    min-width: 12rem;
  }

  @media (max-width: 1100px), (pointer: coarse) {
    .step-header-actions {
      width: 100%;
    }

    .step-header-actions :global(.button) {
      width: 100%;
      min-height: 2.75rem;
    }
  }
</style>
