<script lang="ts">
  import { getLocale, LOCALES, t, type Locale } from '../lib/i18n.svelte';
  import { getTheme, THEMES, type Theme } from '../lib/theme.svelte';
  import Icon from './Icon.svelte';
  import LanguageControl from '../features/LanguageControl.svelte';
  import ThemeControl from '../features/ThemeControl.svelte';
  import { createMediaQuery } from './media-query.svelte.ts';

  const compactQuery = createMediaQuery('(max-width: 900px), (pointer: coarse)');
  const compact = $derived(compactQuery.current);
  let container = $state<HTMLDivElement>();
  let openMenu = $state<'language' | 'theme' | null>(null);
  const currentLocale = $derived(getLocale());
  const currentTheme = $derived(getTheme());
  const localeLabel = $derived(
    LOCALES.find((option) => option.id === currentLocale)?.label ?? currentLocale,
  );
  const themeLabel = $derived(
    t(THEMES.find((option) => option.id === currentTheme)?.label ?? currentTheme),
  );

  $effect(() => {
    if (!compact) openMenu = null;
  });

  $effect(() => {
    if (!openMenu || !container) return;
    const handlePointerDown = (event: PointerEvent): void => {
      if (!container?.contains(event.target as Node)) openMenu = null;
    };
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') openMenu = null;
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  });

  function toggleMenu(menu: 'language' | 'theme'): void {
    openMenu = openMenu === menu ? null : menu;
  }
</script>

{#snippet flag(locale: Locale)}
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
{/snippet}

<div class="display-menu" bind:this={container}>
  {#if compact}
    <div class="display-selectors">
      <div class="display-selector">
        <button
          class="button button-small display-selector-button"
          type="button"
          aria-expanded={openMenu === 'language'}
          aria-controls="display-language-dropdown"
          aria-label={`${t('Sprache')}: ${localeLabel}`}
          title={`${t('Sprache')}: ${localeLabel}`}
          onclick={() => toggleMenu('language')}
        >
          <span class="display-selector-flag" aria-hidden="true">{@render flag(currentLocale)}</span>
          <span>{localeLabel}</span>
          <Icon name="arrow-down" />
        </button>
        {#if openMenu === 'language'}
          <div class="display-dropdown-panel" id="display-language-dropdown">
            <LanguageControl variant="list" onSelect={() => (openMenu = null)} />
          </div>
        {/if}
      </div>
      <div class="display-selector">
        <button
          class="button button-small display-selector-button"
          type="button"
          aria-expanded={openMenu === 'theme'}
          aria-controls="display-theme-dropdown"
          aria-label={`${t('Farbschema')}: ${themeLabel}`}
          title={`${t('Farbschema')}: ${themeLabel}`}
          onclick={() => toggleMenu('theme')}
        >
          <Icon name={currentTheme === 'light' ? 'sun' : 'moon'} />
          <span>{themeLabel}</span>
          <Icon name="arrow-down" />
        </button>
        {#if openMenu === 'theme'}
          <div class="display-dropdown-panel display-dropdown-panel-right" id="display-theme-dropdown">
            <ThemeControl variant="list" onSelect={() => (openMenu = null)} />
          </div>
        {/if}
      </div>
    </div>
  {:else}
    <div class="display-menu-panel">
      <LanguageControl />
      <ThemeControl />
    </div>
  {/if}
</div>

<style>
  .display-menu {
    position: relative;
    display: inline-flex;
    align-items: center;
    min-width: 0;
  }

  .display-menu-panel {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem;
  }

  .display-selectors {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
  }

  .display-selector {
    position: relative;
  }

  .display-selector-button {
    gap: 0.35rem;
    padding-inline: 0.55rem;
    white-space: nowrap;
  }

  .display-selector-button > :global(svg[data-icon='arrow-down']) {
    width: 0.85rem;
    height: 0.85rem;
    color: var(--color-text-muted);
  }

  .display-selector-flag {
    display: inline-flex;
    flex: 0 0 auto;
    width: 1.35rem;
    height: 0.95rem;
    overflow: hidden;
    border-radius: 0.15rem;
  }

  .display-selector-flag :global(svg) {
    display: block;
    width: 100%;
    height: 100%;
  }

  .display-dropdown-panel {
    position: absolute;
    top: calc(100% + 0.35rem);
    left: 0;
    z-index: 35;
    min-width: 11rem;
    padding: 0.4rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-surface);
    box-shadow: 0 10px 30px rgb(0 0 0 / 30%);
  }

  .display-dropdown-panel-right {
    right: 0;
    left: auto;
  }
</style>
