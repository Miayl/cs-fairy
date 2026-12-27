<script lang="ts">
  import { t } from '../lib/i18n.svelte';
  import { pwaUpdateService } from '../lib/pwa/update.svelte';
</script>

{#if pwaUpdateService.needRefresh}
  <div class="pwa-update-banner">
    <span role="status" aria-live="polite">{t('Neue Version verfügbar')}</span>
    <div class="pwa-update-actions">
      <button
        class="button button-primary button-small"
        type="button"
        onclick={() => void pwaUpdateService.applyUpdate()}
      >
        {t('Jetzt neu laden')}
      </button>
      <button
        class="button button-small"
        type="button"
        onclick={() => pwaUpdateService.dismiss()}
      >
        {t('Später')}
      </button>
    </div>
  </div>
{/if}

<style>
  .pwa-update-banner {
    position: fixed;
    bottom: calc(0.75rem + env(safe-area-inset-bottom));
    left: 50%;
    z-index: 80;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    width: min(32rem, calc(100vw - 2rem));
    padding: 0.75rem 0.9rem;
    border: 1px solid var(--color-accent);
    border-radius: var(--radius-md);
    background: var(--color-surface);
    color: var(--color-text);
    box-shadow: 0 12px 32px rgb(0 0 0 / 35%);
    transform: translateX(-50%);
  }

  .pwa-update-actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }
</style>
