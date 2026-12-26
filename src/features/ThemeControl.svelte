<script lang="ts">
  import { t } from '../lib/i18n.svelte';
  import { THEMES, getTheme, setTheme } from '../lib/theme.svelte';
  import Icon from '../ui/Icon.svelte';

  interface Props {
    variant?: 'segmented' | 'list';
    onSelect?: () => void;
  }

  let { variant = 'segmented', onSelect }: Props = $props();

  let current = $derived(getTheme());

  function selectTheme(theme: (typeof THEMES)[number]['id']): void {
    setTheme(theme);
    onSelect?.();
  }
</script>

<div class={variant === 'list' ? 'theme-control list' : 'theme-control'} role="group" aria-label={t('Farbschema')}>
  {#each THEMES as option (option.id)}
    <button
      class={current === option.id ? 'theme-button active' : 'theme-button'}
      type="button"
      aria-pressed={current === option.id}
      aria-label={t(option.label)}
      title={t(option.label)}
      onclick={() => selectTheme(option.id)}
    >
      <Icon name={option.id === 'light' ? 'sun' : 'moon'} />
      {#if variant === 'list'}
        <span class="theme-option-label">{t(option.label)}</span>
      {/if}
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

  .theme-control.list {
    display: grid;
    gap: 0.25rem;
    width: 100%;
    padding: 0;
    border: 0;
    background: transparent;
  }

  .theme-control.list .theme-button {
    display: flex;
    align-items: center;
    justify-content: flex-start;
    gap: 0.55rem;
    width: 100%;
    min-height: 2.75rem;
    height: auto;
    padding: 0.4rem 0.55rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-surface);
    color: var(--color-text);
  }

  .theme-control.list .theme-button.active {
    border-color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 16%, var(--color-surface));
    box-shadow: none;
    color: var(--color-text);
  }

  .theme-option-label {
    font-size: var(--font-size-sm);
    font-weight: 600;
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
