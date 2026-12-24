<script lang="ts">
  import { untrack } from 'svelte';
  import { t } from '../lib/i18n.svelte';
  import Icon from './Icon.svelte';
  import LanguageControl from '../features/LanguageControl.svelte';
  import ThemeControl from '../features/ThemeControl.svelte';

  function isCompactHeader(): boolean {
    return (
      typeof window !== 'undefined' &&
      window.matchMedia('(max-width: 900px), (pointer: coarse)').matches
    );
  }

  let menu = $state<HTMLDetailsElement>();
  let compact = $state(untrack(() => isCompactHeader()));
  let open = $state(untrack(() => !isCompactHeader()));

  $effect(() => {
    const query = window.matchMedia('(max-width: 900px), (pointer: coarse)');
    const update = () => {
      const nextCompact = query.matches;
      if (compact && !nextCompact) open = true;
      compact = nextCompact;
    };
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  });

  $effect(() => {
    if (!compact || !open || !menu) return;
    const handlePointerDown = (event: PointerEvent): void => {
      if (!menu?.contains(event.target as Node)) open = false;
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  });
</script>

<details class="display-menu" bind:this={menu} bind:open>
  <summary
    class="button display-menu-toggle"
    aria-label={t('Sprache und Farbschema')}
    title={t('Sprache und Farbschema')}
  >
    <Icon name="shapes" />
    <span>{t('Anzeige')}</span>
  </summary>
  <div class="display-menu-panel">
    <LanguageControl />
    <ThemeControl />
  </div>
</details>

<style>
  .display-menu {
    position: relative;
    min-width: 0;
  }

  .display-menu-toggle {
    list-style: none;
    user-select: none;
  }

  .display-menu-toggle::-webkit-details-marker {
    display: none;
  }

  .display-menu-panel {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem;
  }

  @media (min-width: 901px) and (pointer: fine) {
    .display-menu-toggle {
      display: none;
    }
  }

  @media (max-width: 900px), (pointer: coarse) {
    .display-menu-panel {
      position: absolute;
      top: calc(100% + 0.35rem);
      right: 0;
      z-index: 30;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.4rem;
      padding: 0.45rem;
      border: 1px solid var(--color-border);
      border-radius: var(--radius-sm);
      background: var(--color-surface);
      box-shadow: 0 10px 30px rgb(0 0 0 / 30%);
    }
  }
</style>
