<script lang="ts">
  import type { Locale } from '../lib/i18n.svelte';

  let { locale }: { locale: Locale } = $props();
</script>

{#if locale === 'de'}
  <svg viewBox="0 0 24 16" aria-hidden="true">
    <rect width="24" height="16" rx="2" fill="#000000" />
    <rect y="5.33" width="24" height="5.34" fill="#dd0000" />
    <rect y="10.67" width="24" height="5.33" rx="1" fill="#ffce00" />
  </svg>
{:else}
  <svg viewBox="0 0 24 16" aria-hidden="true">
    <rect width="24" height="16" rx="2" fill="#012169" />
    <path d="M0 0 L24 16 M24 0 L0 16" stroke="#ffffff" stroke-width="3" />
    <path d="M0 0 L24 16 M24 0 L0 16" stroke="#c8102e" stroke-width="1.2" />
    <path d="M12 0 V16 M0 8 H24" stroke="#ffffff" stroke-width="5" />
    <path d="M12 0 V16 M0 8 H24" stroke="#c8102e" stroke-width="3" />
  </svg>
{/if}

<style>
  svg {
    display: block;
    width: 100%;
    height: auto;
    border-radius: 0.15rem;
    pointer-events: none;
  }
</style>
