<script lang="ts">
  import { LOCALES, getLocale, setLocale, t, type Locale } from '../lib/i18n.svelte';
  import LocaleFlag from '../ui/LocaleFlag.svelte';

  interface Props {
    variant?: 'segmented' | 'list';
    onSelect?: () => void;
  }

  let { variant = 'segmented', onSelect }: Props = $props();

  let current = $derived(getLocale());

  function selectLocale(locale: Locale): void {
    setLocale(locale);
    onSelect?.();
  }
</script>

<div class={variant === 'list' ? 'language-control list' : 'language-control'} role="group" aria-label={t('Sprache')}>
  {#each LOCALES as option (option.id)}
    <button
      class={current === option.id ? 'language-button active' : 'language-button'}
      type="button"
      aria-pressed={current === option.id}
      aria-label={option.label}
      title={option.label}
      onclick={() => selectLocale(option.id as Locale)}
    >
      <span class="language-flag" aria-hidden="true"><LocaleFlag locale={option.id as Locale} /></span>
      {#if variant === 'list'}
        <span class="language-option-label">{option.label}</span>
      {/if}
    </button>
  {/each}
</div>

<style>
  .language-control {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    padding: 0.15rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-surface);
  }

  .language-button {
    display: inline-grid;
    width: 1.85rem;
    height: 1.5rem;
    padding: 0.1rem;
    place-items: center;
    border: 1px solid transparent;
    border-radius: 0.3rem;
    background: transparent;
    cursor: pointer;
  }

  .language-button:hover {
    border-color: var(--color-border);
  }

  .language-button.active {
    border-color: var(--color-accent);
    background: var(--color-accent);
    box-shadow: 0 0 0 1px var(--color-accent);
  }

  .language-button:focus-visible {
    outline: 2px solid var(--color-accent);
    outline-offset: 2px;
  }

  @media (pointer: coarse) {
    .language-button {
      width: 2.75rem;
      height: 2.75rem;
    }
  }

  .language-control.list {
    display: grid;
    gap: 0.25rem;
    width: 100%;
    padding: 0;
    border: 0;
    background: transparent;
  }

  .language-control.list .language-button {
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

  .language-control.list .language-button.active {
    border-color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 16%, var(--color-surface));
    box-shadow: none;
  }

  .language-control.list .language-flag {
    flex: 0 0 auto;
    width: 1.6rem;
  }

  .language-option-label {
    font-size: var(--font-size-sm);
    font-weight: 600;
  }

  .language-flag {
    display: block;
    width: 100%;
    line-height: 0;
  }
</style>
