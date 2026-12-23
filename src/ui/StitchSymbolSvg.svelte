<script lang="ts">
  import { getStitchSymbolById } from '../lib/symbols/stitch-symbols';

  interface Props {
    symbolId?: string | null;
    class?: string;
  }

  let { symbolId, class: className = '' }: Props = $props();
  const symbol = $derived(getStitchSymbolById(symbolId ?? undefined));
</script>

{#if symbol}
  <svg
    class={`stitch-symbol-svg ${className}`.trim()}
    viewBox="0 0 64 64"
    aria-hidden="true"
    focusable="false"
    data-symbol-id={symbol.id}
  >
    <path d={symbol.path} fill="currentColor" fill-rule="evenodd" />
  </svg>
{/if}

<style>
  .stitch-symbol-svg {
    display: block;
    width: 100%;
    height: 100%;
    overflow: visible;
  }
</style>
