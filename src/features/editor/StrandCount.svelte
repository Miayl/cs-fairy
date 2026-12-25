<script lang="ts">
  import { formatFlossStrandCount } from '../../domain/project/model';
  import Icon from '../../ui/Icon.svelte';

  interface Props {
    count: number;
  }

  let { count }: Props = $props();

  const label = $derived(formatFlossStrandCount(count));
</script>

<span class="strand-count" role="img" aria-label={label} title={label}>
  <span aria-hidden="true">{count}</span>
  <Icon name="strands" />
</span>

<style>
  .strand-count {
    display: inline-flex;
    align-items: center;
    gap: 0.16rem;
    vertical-align: middle;
  }

  .strand-count :global(svg) {
    width: 0.95em;
    height: 0.95em;
  }
</style>
