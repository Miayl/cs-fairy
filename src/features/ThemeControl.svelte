<script lang="ts">
  import { t } from '../lib/i18n.svelte';
  import { THEMES, getTheme, setTheme } from '../lib/theme.svelte';
  import Icon from '../ui/Icon.svelte';

  let current = $derived(getTheme());
</script>

<div class="theme-control" role="group" aria-label={t('Farbschema')}>
  {#each THEMES as option (option.id)}
    <button
      class={current === option.id ? 'theme-button active' : 'theme-button'}
      type="button"
      aria-pressed={current === option.id}
      aria-label={t(option.label)}
      title={t(option.label)}
      onclick={() => setTheme(option.id)}
    >
      <Icon name={option.id === 'light' ? 'sun' : 'moon'} />
    </button>
  {/each}
</div>

<style>
  .theme-control {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    padding: 0.15rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-surface);
  }

  .theme-button {
    display: inline-grid;
    width: 1.85rem;
    height: 1.5rem;
    padding: 0.1rem;
    place-items: center;
    border: 1px solid transparent;
    border-radius: 0.3rem;
    background: transparent;
    color: var(--color-text-muted);
    cursor: pointer;
  }

  .theme-button :global(svg) {
    width: 1.05rem;
    height: 1.05rem;
    pointer-events: none;
  }

  .theme-button:hover {
    border-color: var(--color-border);
    color: var(--color-text);
  }

  .theme-button.active {
    border-color: var(--color-accent);
    background: var(--color-accent);
    box-shadow: 0 0 0 1px var(--color-accent);
    color: var(--color-accent-contrast);
  }

  .theme-button:focus-visible {
    outline: 2px solid var(--color-accent);
    outline-offset: 2px;
  }

  @media (pointer: coarse) {
    .theme-button {
      width: 2.75rem;
      height: 2.75rem;
    }
  }
</style>
