<script lang="ts">
  import { tick } from 'svelte';
  import { formatBytes } from '../../lib/format-bytes';
  import { getErrorMessage } from '../../lib/error-message';
  import type { SupabaseSyncMode } from '../../lib/sync/supabase-config';
  import type {
    ImageTransfer,
    SupabaseSyncService,
  } from '../../lib/sync/supabase-sync-service.svelte.ts';
  import { getIntlLocale, t } from '../../lib/i18n.svelte';
  import Icon from '../../ui/Icon.svelte';
  import { captureFocus, restoreFocus } from '../../ui/focus-return';

  interface Props {
    syncService: SupabaseSyncService;
  }

  let { syncService }: Props = $props();

  let dialog = $state<HTMLDialogElement>();
  let returnFocus: HTMLElement | null = null;
  let email = $state('');
  let password = $state('');
  let showPassword = $state(false);
  let passwordInput: HTMLInputElement | undefined = $state();
  let busy = $state(false);
  let error = $state<string | null>(null);
  let message = $state<string | null>(null);

  const cloudAvailability = $derived(syncService.cloudSyncAvailability);
  const cloudAvailable = $derived(cloudAvailability === 'available');
  const cloudUnavailableTitle = $derived(
    cloudAvailability === 'github-pages'
      ? t('Cloud-Sync wird auf GitHub Pages nicht unterstützt.')
      : t('Cloud ist nicht konfiguriert (siehe .env.local).'),
  );

  const statusLabel = $derived.by(() => {
    switch (syncService.status) {
      case 'local-only':
        return syncService.config ? t('Lokal') : t('Nur lokal');
      case 'connecting':
        return t('Verbinde …');
      case 'signed-out':
        return t('Abgemeldet');
      case 'syncing':
        return t('Läuft …');
      case 'conflict':
        return t('Konflikt ({count})', { count: syncService.conflicts.length });
      case 'offline':
        return syncService.pendingCount > 0
          ? t('Offline · {count}', { count: syncService.pendingCount })
          : t('Offline');
      case 'error':
        return t('Fehler');
      case 'pending':
        return t('{count} ausstehend', { count: syncService.pendingCount });
      case 'synced':
        return t('Aktuell');
    }
  });

  const sizingLabel = $derived(
    [
      t('Verbinde …'),
      t('Abgemeldet'),
      t('Konflikt ({count})', { count: 99 }),
      t('Offline · {count}', { count: 999 }),
      t('Offline'),
      t('Fehler'),
      t('{count} ausstehend', { count: 999 }),
      t('Aktuell'),
    ].reduce((longest, candidate) => (candidate.length > longest.length ? candidate : longest)),
  );

  const dateFormatter = $derived(
    new Intl.DateTimeFormat(getIntlLocale(), {
      dateStyle: 'medium',
      timeStyle: 'short',
    }),
  );

  function formatDate(timestamp: string | null): string {
    return timestamp ? dateFormatter.format(new Date(timestamp)) : t('noch nie');
  }

  function transferPercent(transfer: ImageTransfer): number {
    if (transfer.totalBytes <= 0) return 0;
    return Math.min(100, Math.round((transfer.loadedBytes / transfer.totalBytes) * 100));
  }

  function openDialog(): void {
    password = '';
    showPassword = false;
    error = null;
    message = null;
    returnFocus = captureFocus();
    dialog?.showModal();
    dialog?.focus({ preventScroll: true });
  }

  function handleDialogClose(): void {
    showPassword = false;
    error = null;
    message = null;
    restoreFocus(returnFocus);
    returnFocus = null;
  }

  function togglePasswordVisibility(): void {
    showPassword = !showPassword;
    if (!passwordInput) return;
    const end = passwordInput.value.length;
    void tick().then(() => {
      passwordInput?.focus({ preventScroll: true });
      passwordInput?.setSelectionRange(end, end);
    });
  }

  function closeDialog(): void {
    dialog?.close();
  }

  function handleModeChange(mode: SupabaseSyncMode): void {
    error = null;
    message = null;
    try {
      syncService.setMode(mode);
      message =
        mode === 'local'
          ? t('Lokaler Modus aktiv – Änderungen werden nur lokal gespeichert.')
          : t('Cloud-Sync aktiviert.');
    } catch (cause) {
      error = getErrorMessage(cause, t('Modus konnte nicht gewechselt werden.'));
    }
  }

  function handleAuthSubmit(event: SubmitEvent): void {
    const submitter = event.submitter as HTMLButtonElement | null;
    if (submitter?.dataset.action === 'signup') {
      event.preventDefault();
      void handleSignUp();
      return;
    }
    void handleSignIn(event);
  }

  async function handleSignIn(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    busy = true;
    error = null;
    message = null;
    try {
      await syncService.signIn(email, password);
      password = '';
      showPassword = false;
      message = t('Angemeldet und synchronisiert.');
    } catch (cause) {
      error = getErrorMessage(cause, t('Anmeldung fehlgeschlagen.'));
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
      showPassword = false;
    } catch (cause) {
      error = getErrorMessage(cause, t('Registrierung fehlgeschlagen.'));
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
      error = getErrorMessage(cause, t('Abmeldung fehlgeschlagen.'));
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
      error = getErrorMessage(cause, t('Synchronisierung fehlgeschlagen.'));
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
  title={t('Cloud-Synchronisation und Einstellungen')}
>
  <span class={`sync-dot status-${syncService.status}`} aria-hidden="true"></span>
  <span class="sync-status-text" data-sizer={`Sync: ${sizingLabel}`}>
    <span>Sync: {statusLabel}</span>
  </span>
</button>

<dialog
  bind:this={dialog}
  class="sync-dialog"
  aria-labelledby="sync-dialog-heading"
  tabindex="-1"
  onclose={handleDialogClose}
>
  <div class="sync-dialog-header">
    <div>
      <h2 id="sync-dialog-heading">{t('Cloud-Synchronisation')}</h2>
      <p class="sync-dialog-subtitle">
        {t('Optionaler Cloud-Sync zwischen Geräten.')}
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
    {#if cloudAvailability === 'github-pages'}
      <p class="sync-notice" role="note">
        <strong>{t('Cloud-Sync wird auf GitHub Pages nicht unterstützt.')}</strong>
        {t('Auf GitHub Pages werden Projekte nur lokal in diesem Browser gespeichert.')}
      </p>
    {/if}
    {#if !cloudAvailable || syncService.mode === 'local'}
      <p class="sync-notice sync-backup-notice" role="note">
        <strong>{t('Lokale Daten sichern')}</strong>
        {t('Projekte liegen nur in diesem Browserprofil auf dieser Adresse. Durch Löschen der Browserdaten, private Fenster, einen anderen Browser, ein anderes Gerät oder eine andere Adresse gehen sie verloren. Exportiere Projekte regelmäßig als .csfairy-Datei (Projektliste → Exportieren) und bewahre die Datei außerhalb des Browsers auf; importieren kannst du sie über „Projekt importieren“.')}
      </p>
    {/if}
    {#if error}
      <p class="error sync-message" role="alert" aria-live="assertive">{error}</p>
    {/if}
    {#if message}
      <p class="sync-success sync-message" role="status" aria-live="polite">{message}</p>
    {/if}
    {#if syncService.lastError}
      <p class="error sync-message" role="alert" aria-live="assertive">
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
            disabled={!cloudAvailable}
            onclick={() => handleModeChange('supabase')}
            title={cloudAvailable
              ? t('Mit Cloud synchronisieren')
              : cloudUnavailableTitle}
          >
            Cloud
          </button>
        </div>
      </fieldset>
      <p class="sync-status-line">
        <span class={`sync-dot status-${syncService.status}`} aria-hidden="true"></span>
        {statusLabel}
      </p>
      {#if cloudAvailable && syncService.config}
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
              {t('Im lokalen Modus werden Änderungen nur lokal gespeichert und vorgemerkt. Beim Wechsel zu Cloud werden sie übertragen.')}
            </p>
          {:else}
            <p class="sync-hint">
              {t('Ausstehende Änderungen werden automatisch nachgeholt, sobald Cloud erreichbar ist.')}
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
              {syncService.syncing ? t('Läuft …') : t('Synchronisieren')}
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
        </div>
      {:else if cloudAvailability !== 'github-pages'}
        <p class="sync-hint">
          {t('Cloud ist nicht konfiguriert. Setze VITE_SUPABASE_URL und VITE_SUPABASE_ANON_KEY in .env.local und starte die App neu.')}
        </p>
      {/if}
    </section>

    {#if syncService.imageTransfers.length > 0}
      <section class="sync-section" aria-labelledby="sync-transfers-heading">
        <h3 id="sync-transfers-heading">{t('Bildübertragungen')}</h3>
        <ul class="sync-transfer-list">
          {#each syncService.imageTransfers as transfer (transfer.id)}
            <li
              class={transfer.status === 'error'
                ? 'sync-transfer transfer-error'
                : 'sync-transfer'}
            >
              <div class="sync-transfer-head">
                <span class="sync-transfer-name">{transfer.fileName}</span>
                <span class="sync-transfer-percent">
                  {transfer.status === 'error'
                    ? t('Fehler')
                    : `${transferPercent(transfer)} %`}
                </span>
              </div>
              {#if transfer.status === 'error'}
                <p class="error sync-transfer-error">{transfer.error ?? t('Fehler')}</p>
                <p class="sync-meta">{transfer.projectName} · {transfer.direction === 'upload' ? t('Upload') : t('Download')}</p>
              {:else}
                <progress
                  max={Math.max(transfer.totalBytes, 1)}
                  value={transfer.loadedBytes}
                  aria-label={transfer.fileName}
                ></progress>
                <p class="sync-meta">
                  {transfer.direction === 'upload' ? t('Upload') : t('Download')} ·
                  {formatBytes(transfer.loadedBytes)} / {transfer.totalBytes > 0
                    ? formatBytes(transfer.totalBytes)
                    : '?'} · {transfer.projectName}
                </p>
              {/if}
            </li>
          {/each}
        </ul>
      </section>
    {/if}

    {#if cloudAvailable && syncService.config}
      <section class="sync-section" aria-labelledby="sync-auth-heading">
        <h3 id="sync-auth-heading">{t('Anmeldung')}</h3>
        {#if syncService.userEmail}
          <p class="sync-meta">{t('Du bist als')} <strong>{syncService.userEmail}</strong> {t('angemeldet.')}</p>
        {:else}
          <form class="sync-form" onsubmit={handleAuthSubmit}>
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
            <div class="field-label">
              <label for="sync-password">{t('Passwort')}</label>
              <div class="password-input">
                <input
                  bind:this={passwordInput}
                  id="sync-password"
                  class="input password-input-control"
                  type={showPassword ? 'text' : 'password'}
                  autocomplete="current-password"
                  bind:value={password}
                  disabled={busy}
                  required
                />
                <button
                  class="password-toggle"
                  type="button"
                  onclick={togglePasswordVisibility}
                  disabled={busy}
                  aria-label={showPassword ? t('Passwort verbergen') : t('Passwort anzeigen')}
                  title={showPassword ? t('Passwort verbergen') : t('Passwort anzeigen')}
                  aria-controls="sync-password"
                >
                  <Icon name={showPassword ? 'eye-off' : 'eye'} />
                </button>
              </div>
            </div>
            <div class="sync-actions">
              <button
                class="button button-primary button-small"
                type="submit"
                data-action="signin"
                disabled={busy}
              >
                {t('Anmelden')}
              </button>
              <button
                class="button button-small"
                type="submit"
                data-action="signup"
                disabled={busy}
              >
                {t('Registrieren')}
              </button>
            </div>
            <p class="sync-hint">
              {t('Neu hier? Registriere dich mit E-Mail und Passwort. Je nach Cloud-Einstellung musst du die E-Mail-Adresse zuerst bestätigen.')}
            </p>
          </form>
        {/if}
      </section>
    {/if}
  </div>
</dialog>

<style>
  .sync-status-button {
    flex: 0 0 auto;
    justify-content: flex-start;
  }

  .sync-status-text {
    display: grid;
  }

  .sync-status-text::before {
    grid-area: 1 / 1;
    content: attr(data-sizer);
    visibility: hidden;
    white-space: nowrap;
  }

  .sync-status-text > span {
    grid-area: 1 / 1;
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
    background: var(--color-success);
  }

  .sync-dot.status-pending,
  .sync-dot.status-connecting,
  .sync-dot.status-syncing {
    background: var(--color-warning);
  }

  .sync-dot.status-signed-out,
  .sync-dot.status-offline,
  .sync-dot.status-error,
  .sync-dot.status-conflict {
    background: var(--color-danger);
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
    gap: var(--space-3);
    padding: 0.95rem 1.1rem 0.8rem;
    border-bottom: 1px solid var(--color-border);
  }

  .sync-dialog-header h2 {
    margin: 0;
    font-size: var(--font-size-lg);
  }

  .sync-dialog-subtitle {
    margin: var(--space-1) 0 0;
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
    line-height: 1.35;
  }

  .sync-dialog-body {
    display: grid;
    gap: 0.9rem;
    padding: var(--space-4) 1.1rem 1.1rem;
    overflow-y: auto;
    max-height: calc(92vh - 4.5rem);
    overscroll-behavior: contain;
  }

  .sync-message {
    margin: 0;
  }

  .sync-notice {
    margin: 0;
    padding: 0.55rem 0.65rem;
    border: 1px solid var(--color-border);
    border-left: 3px solid var(--color-accent);
    border-radius: var(--radius-sm);
    background: var(--color-bg);
    color: var(--color-text);
    font-size: var(--font-size-sm);
    line-height: 1.4;
  }

  .sync-notice strong {
    display: block;
    margin-bottom: 0.15rem;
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
    font-size: var(--font-size-md);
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
    font-size: var(--font-size-sm);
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
    font-size: var(--font-size-sm);
    line-height: 1.35;
  }

  .sync-hint {
    margin: 0;
    color: var(--color-text-muted);
    font-size: var(--font-size-xs);
    line-height: 1.35;
  }

  .sync-form {
    display: grid;
    gap: 0.55rem;
  }

  .password-input {
    position: relative;
    display: grid;
  }

  .password-input-control {
    padding-right: 3rem;
  }

  .password-toggle {
    position: absolute;
    top: 50%;
    right: 0.2rem;
    display: inline-grid;
    width: 2.5rem;
    height: 2.5rem;
    min-width: 2.5rem;
    place-items: center;
    padding: 0;
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--color-text-muted);
    cursor: pointer;
    transform: translateY(-50%);
  }

  .password-toggle:hover:not(:disabled) {
    background: var(--color-surface-muted);
    color: var(--color-text);
  }

  .password-toggle:focus-visible {
    outline: 2px solid var(--color-accent);
    outline-offset: 1px;
  }

  .password-toggle:disabled {
    cursor: default;
    opacity: 0.5;
  }

  @media (pointer: coarse) {
    .password-input-control {
      padding-right: 3.25rem;
    }

    .password-toggle {
      right: 0.1rem;
      width: 2.75rem;
      height: 2.75rem;
      min-width: 2.75rem;
    }
  }

  .sync-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.45rem;
  }

  .sync-transfer-list {
    display: grid;
    gap: 0.55rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .sync-transfer {
    display: grid;
    gap: var(--space-1);
    padding: var(--space-2) 0.6rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-surface);
  }

  .sync-transfer.transfer-error {
    border-color: var(--color-danger);
  }

  .sync-transfer-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-2);
  }

  .sync-transfer-name {
    min-width: 0;
    overflow-wrap: anywhere;
    font-weight: 600;
    font-size: var(--font-size-sm);
  }

  .sync-transfer-percent {
    flex: 0 0 auto;
    color: var(--color-text-muted);
    font-size: var(--font-size-xs);
  }

  .sync-transfer progress {
    width: 100%;
    height: 0.5rem;
  }

  .sync-transfer-error {
    margin: 0;
    font-size: var(--font-size-xs);
    overflow-wrap: anywhere;
  }
</style>
