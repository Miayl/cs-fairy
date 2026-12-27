<script lang="ts">
  import { t } from '../lib/i18n.svelte';
  import { getPwaPlatform } from '../lib/pwa/environment';
  import { pwaInstallService } from '../lib/pwa/install.svelte';
  import Icon from './Icon.svelte';
  import ModalDialog from './ModalDialog.svelte';

  let instructionsOpen = $state(false);
  const platform = getPwaPlatform();
  const isProductionBuild = import.meta.env.PROD;

  async function handleInstall(): Promise<void> {
    if (pwaInstallService.canPrompt) {
      await pwaInstallService.promptInstall();
      return;
    }
    instructionsOpen = true;
  }
</script>

{#if isProductionBuild && !pwaInstallService.installed}
  <button
    class="button button-primary install-app-button"
    type="button"
    onclick={() => void handleInstall()}
  >
    <Icon name="download" />
    {t('App installieren')}
  </button>
{/if}

{#if instructionsOpen && !pwaInstallService.installed}
  <ModalDialog
    title={t('App installieren')}
    size="sm"
    onClose={() => (instructionsOpen = false)}
  >
    {#if platform === 'ios'}
      <p>{t('Öffne das Teilen-Menü und wähle „Zum Home-Bildschirm“ aus.')}</p>
    {:else if platform === 'firefox'}
      <p>
        {t('Firefox auf dem Desktop kann Web-Apps nicht installieren. Nutze Chromium, Chrome oder Edge zum Installieren oder lege ein Lesezeichen an.')}
      </p>
    {:else}
      <p>
        {t('Öffne das Browser-Menü und wähle „App installieren“ oder „Zum Startbildschirm hinzufügen“ aus. Unter Windows kannst du die App auch an die Taskleiste anheften.')}
      </p>
    {/if}
    {#snippet footer()}
      <button
        class="button"
        type="button"
        onclick={() => (instructionsOpen = false)}
        data-autofocus
      >
        {t('Schließen')}
      </button>
    {/snippet}
  </ModalDialog>
{/if}

<style>
  .install-app-button {
    min-height: 2.75rem;
    padding: 0.5rem 1rem;
    font-weight: 700;
    box-shadow: 0 4px 14px color-mix(in srgb, var(--color-accent) 35%, transparent);
  }
</style>
