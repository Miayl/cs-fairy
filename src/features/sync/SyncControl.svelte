<script lang="ts">
  import type { SupabaseSyncMode } from '../../lib/sync/supabase-config';
  import type { SupabaseSyncService } from '../../lib/sync/supabase-sync-service.svelte.ts';
  import { getLocale, t } from '../../lib/i18n.svelte';
  import Icon from '../../ui/Icon.svelte';

  interface Props {
    syncService: SupabaseSyncService;
  }

  let { syncService }: Props = $props();

  let dialog = $state<HTMLDialogElement>();
  let url = $state('');
  let anonKey = $state('');
  let email = $state('');
  let password = $state('');
  let busy = $state(false);
  let error = $state<string | null>(null);
  let message = $state<string | null>(null);
  let showSecrets = $state(false);

  const statusLabel = $derived.by(() => {
    switch (syncService.status) {
      case 'local-only':
        return syncService.config ? t('Lokal') : t('Nur lokal');
      case 'connecting':
        return t('Prüfe Anmeldung …');
      case 'signed-out':
        return t('Supabase: abgemeldet');
      case 'syncing':
        return t('Läuft …');
      case 'offline':
        return syncService.pendingCount > 0
          ? t('Offline · {count} ausstehend', { count: syncService.pendingCount })
          : t('Offline');
      case 'error':
        return t('Sync-Fehler');
      case 'pending':
        return t('{count} ausstehend', { count: syncService.pendingCount });
      case 'synced':
        return t('Aktuell');
    }
  });

  const dateFormatter = $derived(
    new Intl.DateTimeFormat(getLocale() === 'de' ? 'de-DE' : 'en-US', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }),
  );

  function formatDate(timestamp: string | null): string {
    return timestamp ? dateFormatter.format(new Date(timestamp)) : t('noch nie');
  }

  function openDialog(): void {
    url = syncService.config?.url ?? '';
    anonKey = syncService.config?.anonKey ?? '';
    password = '';
    error = null;
    message = null;
    showSecrets = false;
    dialog?.showModal();
  }

  function closeDialog(): void {
    dialog?.close();
  }

  function errorText(cause: unknown, fallback: string): string {
    return cause instanceof Error && cause.message ? cause.message : fallback;
  }

  function handleModeChange(mode: SupabaseSyncMode): void {
    error = null;
    message = null;
    try {
      syncService.setMode(mode);
      message =
        mode === 'local'
          ? t('Lokaler Modus aktiv – Änderungen werden nur lokal gespeichert.')
          : t('Supabase-Sync aktiviert.');
    } catch (cause) {
      error = errorText(cause, t('Modus konnte nicht gewechselt werden.'));
    }
  }

  async function handleSaveConfig(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    busy = true;
    error = null;
    message = null;
    try {
      await syncService.saveConfig({ url, anonKey });
      message = t('Supabase-Konfiguration gespeichert.');
    } catch (cause) {
      error = errorText(cause, t('Konfiguration konnte nicht gespeichert werden.'));
    } finally {
      busy = false;
    }
  }

  async function handleClearConfig(): Promise<void> {
    const confirmed = window.confirm(
      t('Supabase-Konfiguration wirklich entfernen? Die lokalen Projekte bleiben erhalten.'),
    );
    if (!confirmed) return;
    busy = true;
    error = null;
    message = null;
    try {
      await syncService.clearConfig();
      url = '';
      anonKey = '';
      email = '';
      password = '';
      message = t('Supabase-Konfiguration entfernt. Es wird wieder nur lokal gespeichert.');
    } catch (cause) {
      error = errorText(cause, t('Konfiguration konnte nicht entfernt werden.'));
    } finally {
      busy = false;
    }
  }

  async function handleSignIn(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    busy = true;
    error = null;
    message = null;
    try {
      await syncService.signIn(email, password);
      password = '';
      message = t('Angemeldet und synchronisiert.');
    } catch (cause) {
      error = errorText(cause, t('Anmeldung fehlgeschlagen.'));
    } finally {
      busy = false;
    }
  }

  async function handleSignUp(): Promise<void> {
    busy = true;
    error = null;
    message = null;
    try {
      message = await syncService.signUp(email, password);
      password = '';
    } catch (cause) {
      error = errorText(cause, t('Registrierung fehlgeschlagen.'));
    } finally {
      busy = false;
    }
  }

  async function handleSignOut(): Promise<void> {
    busy = true;
    error = null;
    message = null;
    try {
      await syncService.signOut();
      message = t('Abgemeldet. Es wird bis zur nächsten Anmeldung nur lokal gespeichert.');
    } catch (cause) {
      error = errorText(cause, t('Abmeldung fehlgeschlagen.'));
    } finally {
      busy = false;
    }
  }

  async function handleSyncNow(): Promise<void> {
    busy = true;
    error = null;
    message = null;
    try {
      await syncService.syncNow();
      if (syncService.lastError) {
        error = syncService.lastError;
      } else {
        message = t('Synchronisierung abgeschlossen.');
      }
    } catch (cause) {
      error = errorText(cause, t('Synchronisierung fehlgeschlagen.'));
    } finally {
      busy = false;
    }
  }
</script>

<button
  class="button button-small sync-status-button"
  type="button"
  onclick={openDialog}
  aria-label={t('Synchronisation: {status}', { status: statusLabel })}
  title={t('Supabase-Synchronisation und Einstellungen')}
>
  <span class={`sync-dot status-${syncService.status}`} aria-hidden="true"></span>
  <span>Sync: {statusLabel}</span>
</button>

<dialog
  bind:this={dialog}
  class="sync-dialog"
  aria-labelledby="sync-dialog-heading"
  onclose={() => {
    error = null;
    message = null;
    showSecrets = false;
  }}
>
  <div class="sync-dialog-header">
    <div>
      <h2 id="sync-dialog-heading">{t('Supabase-Synchronisation')}</h2>
      <p class="sync-dialog-subtitle">
        {t('Optionaler Cloud-Sync zwischen Geräten. Ohne Konfiguration bleiben alle Projekte lokal.')}
      </p>
    </div>
    <button
      class="button button-ghost icon-button"
      type="button"
      onclick={closeDialog}
      aria-label={t('Synchronisations-Einstellungen schließen')}
      title={t('Schließen')}
    >
      <Icon name="close" />
    </button>
  </div>

  <div class="sync-dialog-body">
    {#if error}
      <p class="error sync-message" role="alert">{error}</p>
    {/if}
    {#if message}
      <p class="sync-success sync-message" role="status">{message}</p>
    {/if}
    {#if syncService.lastError}
      <p class="error sync-message" role="alert">
        {t('Letzter Sync-Fehler')}: {syncService.lastError}
      </p>
    {/if}

    <section class="sync-section" aria-labelledby="sync-status-heading">
      <h3 id="sync-status-heading">{t('Status')}</h3>
      <fieldset class="sync-mode-switch">
        <legend>{t('Speichermodus')}</legend>
        <div class="sync-mode-options">
          <button
            class="button button-small"
            type="button"
            aria-pressed={syncService.mode === 'local'}
            onclick={() => handleModeChange('local')}
          >
            {t('Lokal')}
          </button>
          <button
            class="button button-small"
            type="button"
            aria-pressed={syncService.mode === 'supabase'}
            disabled={!syncService.config}
            onclick={() => handleModeChange('supabase')}
            title={syncService.config
              ? t('Mit Supabase synchronisieren')
              : t('Zuerst Supabase-Konfiguration speichern')}
          >
            Supabase
          </button>
        </div>
      </fieldset>
      <p class="sync-status-line">
        <span class={`sync-dot status-${syncService.status}`} aria-hidden="true"></span>
        {statusLabel}
      </p>
      {#if syncService.config}
        <p class="sync-meta">
          {t('Projekt')}: <span class="sync-url"
            >{showSecrets ? syncService.config.url : '••••••••••••'}</span
          >
        </p>
        {#if syncService.userEmail}
          <p class="sync-meta">{t('Angemeldet als')} <strong>{syncService.userEmail}</strong></p>
        {/if}
        <p class="sync-meta">
          {t('Ausstehende Änderungen')}: {syncService.pendingCount} · {t('Letzter Sync')}:
          {formatDate(syncService.lastSyncAt)}
        </p>
        {#if syncService.pendingCount > 0}
          {#if syncService.mode === 'local'}
            <p class="sync-hint">
              {t('Im lokalen Modus werden Änderungen nur lokal gespeichert und vorgemerkt. Beim Wechsel zu Supabase werden sie übertragen.')}
            </p>
          {:else}
            <p class="sync-hint">
              {t('Ausstehende Änderungen werden automatisch nachgeholt, sobald Supabase erreichbar ist.')}
            </p>
          {/if}
        {/if}
        <div class="sync-actions">
          {#if syncService.userEmail && syncService.mode === 'supabase'}
            <button
              class="button button-small"
              type="button"
              onclick={handleSyncNow}
              disabled={busy || syncService.syncing || !syncService.userId}
            >
              <Icon name="rotate-ccw" />
              {syncService.syncing ? t('Läuft …') : t('Jetzt synchronisieren')}
            </button>
          {/if}
          {#if syncService.userEmail}
            <button
              class="button button-small"
              type="button"
              onclick={handleSignOut}
              disabled={busy}
            >
              {t('Abmelden')}
            </button>
          {/if}
          <button
            class="button button-small button-danger"
            type="button"
            onclick={handleClearConfig}
            disabled={busy}
          >
            {t('Konfiguration entfernen')}
          </button>
        </div>
      {/if}
    </section>

    <section class="sync-section" aria-labelledby="sync-config-heading">
      <div class="sync-section-heading">
        <h3 id="sync-config-heading">{t('Supabase-Projekt')}</h3>
        <button
          class="button button-ghost icon-button"
          type="button"
          aria-label={showSecrets ? t('URL und Key verbergen') : t('URL und Key anzeigen')}
          aria-pressed={showSecrets}
          title={showSecrets ? t('URL und Key verbergen') : t('URL und Key anzeigen')}
          onclick={() => (showSecrets = !showSecrets)}
        >
          <Icon name={showSecrets ? 'eye-off' : 'eye'} />
        </button>
      </div>
      <form class="sync-form" onsubmit={handleSaveConfig}>
        <label class="field-label">
          {t('Supabase-URL')}
          <input
            class="input"
            type={showSecrets ? 'url' : 'password'}
            placeholder="https://dein-projekt.supabase.co"
            autocomplete="off"
            bind:value={url}
            disabled={busy}
            required
          />
        </label>
        <label class="field-label">
          {t('Anon-/Publishable-Key')}
          <input
            class="input"
            type={showSecrets ? 'text' : 'password'}
            spellcheck="false"
            autocomplete="off"
            bind:value={anonKey}
            disabled={busy}
            required
          />
        </label>
        <div class="sync-actions">
          <button
            class="button button-primary button-small icon-button"
            type="submit"
            disabled={busy}
            aria-label={t('Konfiguration speichern')}
            title={t('Konfiguration speichern')}
          >
            <Icon name="save" />
          </button>
        </div>
      </form>
    </section>

    {#if syncService.config}
      <section class="sync-section" aria-labelledby="sync-auth-heading">
        <h3 id="sync-auth-heading">{t('Anmeldung')}</h3>
        {#if syncService.userEmail}
          <p class="sync-meta">{t('Du bist als')} <strong>{syncService.userEmail}</strong> {t('angemeldet.')}</p>
        {:else}
          <form class="sync-form" onsubmit={handleSignIn}>
            <label class="field-label">
              {t('E-Mail')}
              <input
                class="input"
                type="email"
                autocomplete="email"
                bind:value={email}
                disabled={busy}
                required
              />
            </label>
            <label class="field-label">
              {t('Passwort')}
              <input
                class="input"
                type="password"
                autocomplete="current-password"
                bind:value={password}
                disabled={busy}
                required
              />
            </label>
            <div class="sync-actions">
              <button class="button button-primary button-small" type="submit" disabled={busy}>
                {t('Anmelden')}
              </button>
              <button
                class="button button-small"
                type="button"
                onclick={handleSignUp}
                disabled={busy}
              >
                {t('Registrieren')}
              </button>
            </div>
            <p class="sync-hint">
              {t('Neu hier? Registriere dich mit E-Mail und Passwort. Je nach Supabase-Einstellung musst du die E-Mail-Adresse zuerst bestätigen.')}
            </p>
          </form>
        {/if}
      </section>
    {/if}
  </div>
</dialog>

<style>
  .sync-status-button {
    gap: 0.4rem;
    white-space: nowrap;
  }

  .sync-dot {
    display: inline-block;
    width: 0.55rem;
    height: 0.55rem;
    flex: 0 0 auto;
    border-radius: 999px;
    background: var(--color-text-muted);
  }

  .sync-dot.status-synced {
    background: #009e73;
  }

  .sync-dot.status-pending,
  .sync-dot.status-connecting,
  .sync-dot.status-syncing {
    background: #e69f00;
  }

  .sync-dot.status-signed-out,
  .sync-dot.status-offline,
  .sync-dot.status-error {
    background: var(--color-danger, #d55e00);
  }

  .sync-dialog {
    width: min(96vw, 38rem);
    max-height: 92vh;
    padding: 0;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface);
    color: var(--color-text);
    box-shadow: 0 22px 60px rgb(0 0 0 / 40%);
  }

  .sync-dialog::backdrop {
    background: rgb(20 20 20 / 52%);
  }

  .sync-dialog-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 0.95rem 1.1rem 0.8rem;
    border-bottom: 1px solid var(--color-border);
  }

  .sync-dialog-header h2 {
    margin: 0;
    font-size: 1.1rem;
  }

  .sync-dialog-subtitle {
    margin: 0.25rem 0 0;
    color: var(--color-text-muted);
    font-size: 0.85rem;
    line-height: 1.35;
  }

  .sync-dialog-body {
    display: grid;
    gap: 0.9rem;
    padding: 1rem 1.1rem 1.1rem;
    overflow-y: auto;
    max-height: calc(92vh - 4.5rem);
    overscroll-behavior: contain;
  }

  .sync-message {
    margin: 0;
  }

  .sync-success {
    color: var(--color-text);
  }

  .sync-section {
    display: grid;
    gap: 0.55rem;
    padding: 0.8rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-bg);
  }

  .sync-section h3 {
    margin: 0;
    font-size: 0.95rem;
  }

  .sync-section-heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .sync-status-line {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    margin: 0;
    font-weight: 600;
  }

  .sync-mode-switch {
    display: grid;
    gap: 0.35rem;
    margin: 0;
    padding: 0;
    border: 0;
  }

  .sync-mode-switch legend {
    padding: 0;
    color: var(--color-text-muted);
    font-size: 0.82rem;
  }

  .sync-mode-options {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }

  .sync-mode-options button[aria-pressed='true'] {
    border-color: var(--color-accent);
    background: var(--color-accent);
    color: var(--color-accent-contrast);
  }

  .sync-meta {
    margin: 0;
    color: var(--color-text-muted);
    font-size: 0.85rem;
    line-height: 1.35;
  }

  .sync-url {
    overflow-wrap: anywhere;
  }

  .sync-hint {
    margin: 0;
    color: var(--color-text-muted);
    font-size: 0.8rem;
    line-height: 1.35;
  }

  .sync-form {
    display: grid;
    gap: 0.55rem;
  }

  .sync-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.45rem;
  }
</style>
