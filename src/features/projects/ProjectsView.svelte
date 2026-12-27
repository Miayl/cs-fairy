<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { isProjectNameTaken } from '../../domain/project/project-name';
  import { createProject, type Project } from '../../domain/project/model';
  import { createEmptyHistory } from '../../lib/history/project-history';
  import { getErrorMessage } from '../../lib/error-message';
  import type { ProjectArchiveData } from '../../lib/project-transfer/project-archive';
  import {
    downloadProjectArchive,
    exportProjectToArchive,
  } from '../../lib/project-transfer/project-export';
  import {
    decodeProjectArchiveFile,
    importProjectArchive,
    type ProjectImportMode,
  } from '../../lib/project-transfer/project-import';
  import {
    ProjectAlreadyExistsError,
    type ProjectRepository,
    type TrashProjectRecord,
  } from '../../lib/storage/project-repository';
  import { getTrashEntryRetention } from '../../lib/storage/trash-policy';
  import { formatBytes } from '../../lib/format-bytes';
  import {
    type ImageTransfer,
    type ProjectSyncBadge,
    type SupabaseSyncService,
  } from '../../lib/sync/supabase-sync-service.svelte.ts';
  import { getIntlLocale, t } from '../../lib/i18n.svelte';
  import GitHubLink from '../../ui/GitHubLink.svelte';
  import Icon from '../../ui/Icon.svelte';
  import { captureFocus, restoreFocus } from '../../ui/focus-return';
  import ModalDialog from '../../ui/ModalDialog.svelte';
  import DisplayMenu from '../../ui/DisplayMenu.svelte';
  import UserGuideLink from '../../ui/UserGuideLink.svelte';
  import SyncControl from '../sync/SyncControl.svelte';

  interface Props {
    repository: ProjectRepository;
    syncService: SupabaseSyncService;
    onOpen: (projectId: string) => void;
  }

  let { repository, syncService, onOpen }: Props = $props();

  let projects = $state<Project[]>([]);
  let loading = $state(true);
  let errorMessage = $state<string | null>(null);
  let statusMessage = $state<string | null>(null);
  let newProjectName = $state('');
  let creating = $state(false);
  let importing = $state(false);
  let exportingProjectId = $state<string | null>(null);
  let importInput = $state<HTMLInputElement>();
  let conflictDialog = $state<HTMLDialogElement>();
  let conflictReturnFocus: HTMLElement | null = null;
  let pendingImport = $state.raw<ProjectArchiveData | null>(null);
  let conflictStep = $state<'conflict' | 'confirm-replace'>('conflict');
  let deleteDialogOpen = $state(false);
  let pendingDelete = $state<Project | null>(null);
  let deleting = $state(false);
  let trashEntries = $state<TrashProjectRecord[]>([]);
  let trashError = $state<string | null>(null);
  let restoringTrashId = $state<string | null>(null);

  const dateFormatter = $derived(
    new Intl.DateTimeFormat(getIntlLocale(), {
      dateStyle: 'medium',
      timeStyle: 'short',
    }),
  );
  const projectCards = $derived(
    projects.map((project) => ({
      project,
      syncBadge: syncService.getProjectSyncBadge(project.id),
      transfer: syncService.getProjectImageTransfer(project.id),
    })),
  );
  const trashItems = $derived(
    trashEntries.map((entry) => ({
      entry,
      ...getTrashEntryRetention(entry.deletedAt),
    })),
  );

  function projectSyncLabel(badge: ProjectSyncBadge): string {
    switch (badge.status) {
      case 'conflict':
        return t('Konflikt');
      case 'error':
        return t('Fehler');
      case 'pending':
        return t('{count} ausstehend', { count: badge.pendingCount });
      case 'synced':
        return t('Synchronisiert');
    }
  }

  function transferSummary(transfer: ImageTransfer): string {
    if (transfer.status === 'error') {
      return `${t('Fehler')}: ${transfer.fileName}${transfer.error ? ` – ${transfer.error}` : ''}`;
    }
    const percent =
      transfer.totalBytes > 0
        ? Math.min(100, Math.round((transfer.loadedBytes / transfer.totalBytes) * 100))
        : 0;
    const total = transfer.totalBytes > 0 ? formatBytes(transfer.totalBytes) : '?';
    const action =
      transfer.direction === 'upload' ? t('Bild wird hochgeladen') : t('Bild wird heruntergeladen');
    return `${action}: ${transfer.fileName} · ${percent} % (${formatBytes(transfer.loadedBytes)} / ${total})`;
  }

  onMount(() => {
    void loadProjects();
  });

  async function loadProjects(): Promise<void> {
    loading = true;
    errorMessage = null;

    try {
      await refreshProjects();
    } catch (error) {
      console.error('Failed to load projects', error);
      errorMessage = t('Projekte konnten nicht geladen werden.');
    } finally {
      loading = false;
    }
  }

  async function handleCreate(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    const name = newProjectName.trim();
    if (!name || creating) return;

    creating = true;
    errorMessage = null;
    statusMessage = null;

    try {
      const existing = await repository.listProjects();
      if (isProjectNameTaken(existing, name)) {
        errorMessage = t('Ein Projekt mit dem Namen „{name}“ existiert bereits.', { name });
        return;
      }
      const project = createProject(name);
      await repository.saveEditorState(project, createEmptyHistory(project.id));
      newProjectName = '';
      onOpen(project.id);
    } catch (error) {
      console.error('Failed to create project', error);
      errorMessage = t('Projekt konnte nicht angelegt werden.');
    } finally {
      creating = false;
    }
  }

  function requestDelete(project: Project): void {
    pendingDelete = project;
    deleteDialogOpen = true;
  }

  function finishDeleteDialog(): void {
    deleteDialogOpen = false;
    pendingDelete = null;
  }

  function closeDeleteDialog(): void {
    if (deleting) return;
    finishDeleteDialog();
  }

  async function confirmDelete(): Promise<void> {
    const project = pendingDelete;
    if (!project || deleting) return;
    deleting = true;
    errorMessage = null;
    statusMessage = null;
    try {
      await repository.deleteProject(project.id);
      await refreshProjects();
      statusMessage = t('Projekt „{name}“ wurde in den Papierkorb verschoben.', {
        name: project.name,
      });
    } catch (error) {
      console.error('Failed to delete project', error);
      errorMessage = t('Projekt konnte nicht gelöscht werden.');
    } finally {
      deleting = false;
      finishDeleteDialog();
    }
  }

  async function restoreTrashProject(entry: TrashProjectRecord): Promise<void> {
    if (restoringTrashId) return;
    restoringTrashId = entry.id;
    trashError = null;
    errorMessage = null;
    statusMessage = null;
    try {
      const restored = await repository.restoreTrashProject(entry.id);
      await refreshProjects();
      statusMessage = t('Projekt „{name}“ wurde wiederhergestellt.', { name: restored.name });
    } catch (error) {
      console.error('Failed to restore project', error);
      trashError =
        error instanceof ProjectAlreadyExistsError
          ? t('Projekt existiert bereits.')
          : getErrorMessage(error, t('Projekt konnte nicht wiederhergestellt werden.'));
    } finally {
      restoringTrashId = null;
    }
  }

  function formatDate(timestamp: string): string {
    return dateFormatter.format(new Date(timestamp));
  }

  function trashExpiryLabel(daysRemaining: number): string {
    if (daysRemaining <= 0) return t('Läuft heute ab');
    if (daysRemaining === 1) return t('Noch 1 Tag bis zur endgültigen Löschung');
    return t('Noch {count} Tage bis zur endgültigen Löschung', { count: daysRemaining });
  }

  async function refreshProjects(): Promise<void> {
    const [nextProjects, nextTrash] = await Promise.all([
      repository.listProjects(),
      repository.listTrash(),
    ]);
    projects = nextProjects;
    trashEntries = nextTrash;
  }

  async function handleExport(project: Project): Promise<void> {
    if (exportingProjectId) return;
    exportingProjectId = project.id;
    errorMessage = null;
    statusMessage = null;
    try {
      const archive = await exportProjectToArchive(repository, project);
      downloadProjectArchive(archive.bytes, archive.fileName);
      statusMessage = t('Projekt „{name}“ wurde exportiert.', { name: project.name });
    } catch (error) {
      console.error('Failed to export project', error);
      errorMessage = getErrorMessage(error, t('Projekt konnte nicht exportiert werden.'));
    } finally {
      exportingProjectId = null;
    }
  }

  function openImportPicker(): void {
    errorMessage = null;
    statusMessage = null;
    importInput?.click();
  }

  async function handleImportInput(event: Event): Promise<void> {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file || importing) return;

    importing = true;
    errorMessage = null;
    statusMessage = null;
    try {
      const archive = await decodeProjectArchiveFile(file);
      const existing = await repository.getProject(archive.project.id);
      if (existing) {
        pendingImport = archive;
        conflictStep = 'conflict';
        conflictReturnFocus = captureFocus();
        await tick();
        conflictDialog?.showModal();
        conflictDialog?.focus({ preventScroll: true });
      } else {
        const imported = await importProjectArchive(repository, archive, 'new');
        await refreshProjects();
        statusMessage = t('Projekt „{name}“ wurde importiert.', { name: imported.name });
      }
    } catch (error) {
      console.error('Failed to import project', error);
      errorMessage = getErrorMessage(error, t('Projekt konnte nicht importiert werden.'));
    } finally {
      importing = false;
    }
  }

  async function commitImport(mode: ProjectImportMode): Promise<void> {
    if (!pendingImport || importing) return;
    const archive = pendingImport;
    importing = true;
    errorMessage = null;
    statusMessage = null;
    try {
      const imported = await importProjectArchive(repository, archive, mode);
      closeConflictDialog();
      await refreshProjects();
      statusMessage =
        mode === 'copy'
          ? t('Projekt „{name}“ wurde als Kopie importiert.', { name: imported.name })
          : t('Projekt „{name}“ wurde importiert.', { name: imported.name });
    } catch (error) {
      console.error('Failed to import project', error);
      closeConflictDialog();
      errorMessage = getErrorMessage(error, t('Projekt konnte nicht importiert werden.'));
    } finally {
      importing = false;
    }
  }

  function closeConflictDialog(): void {
    if (conflictDialog?.open) conflictDialog.close();
    pendingImport = null;
    conflictStep = 'conflict';
    restoreFocus(conflictReturnFocus);
    conflictReturnFocus = null;
  }

  function handleConflictClose(): void {
    pendingImport = null;
    conflictStep = 'conflict';
    restoreFocus(conflictReturnFocus);
    conflictReturnFocus = null;
  }

  $effect(() => {
    if (syncService.dataVersion > 0) {
      void refreshProjects().catch((error) => {
        console.error('Failed to reload projects after sync', error);
      });
    }
  });
</script>

<div class="projects-page">
  <header class="page-header">
    <div>
      <h1>Cross Stitch Fairy</h1>
      <p class="subtitle">{t('Kreuzstichvorlagen digitalisieren')}</p>
    </div>
    <div class="header-actions">
      <UserGuideLink />
      <DisplayMenu />
      <SyncControl {syncService} />
      <button class="button" type="button" onclick={openImportPicker} disabled={importing}>
        <Icon name="upload" />
        {importing ? t('Wird importiert …') : t('Projekt importieren')}
      </button>
      <input
        class="sr-only"
        type="file"
        accept=".csfairy,application/zip"
        aria-label={t('Projektdatei auswählen')}
        bind:this={importInput}
        onchange={handleImportInput}
      />
    </div>
  </header>

  {#if errorMessage}
    <p class="page-message error" role="alert" aria-live="assertive">{errorMessage}</p>
  {/if}
  {#if statusMessage}
    <p class="page-message status-message" role="status" aria-live="polite">{statusMessage}</p>
  {/if}

  <section class="create-panel" aria-labelledby="create-heading">
    <h2 id="create-heading">{t('Neues Projekt')}</h2>
    <form class="create-form" onsubmit={handleCreate}>
      <label class="sr-only" for="project-name">{t('Projektname')}</label>
      <input
        id="project-name"
        class="input"
        type="text"
        placeholder={t('Projektname')}
        maxlength="120"
        autocomplete="off"
        bind:value={newProjectName}
      />
      <button
        class="button button-primary create-submit"
        type="submit"
        disabled={creating || newProjectName.trim().length === 0}
        aria-label={creating ? t('Projekt wird angelegt') : t('Projekt anlegen')}
        title={t('Projekt anlegen')}
      >
        <Icon name="plus" />
        {creating ? t('Wird angelegt …') : t('Anlegen')}
      </button>
    </form>
  </section>

  <section class="project-list" aria-labelledby="projects-heading">
    <h2 id="projects-heading">{t('Projekte')}</h2>

    {#if loading}
      <p class="status-text" role="status" aria-live="polite">{t('Projekte werden geladen …')}</p>
    {:else if projects.length === 0}
      <div class="empty-state">{t('Noch keine Projekte. Lege oben dein erstes Projekt an.')}</div>
    {:else}
      <ul class="project-grid">
        {#each projectCards as { project, syncBadge, transfer } (project.id)}
          <li class="project-card">
            <button
              class="project-card-open"
              type="button"
              onclick={() => onOpen(project.id)}
              aria-label={t('Projekt {name} öffnen', { name: project.name })}
            ></button>
            <div class="project-card-body">
              <h3>{project.name}</h3>
              <p class="project-meta">
                {t('Zuletzt bearbeitet')}: {formatDate(project.updatedAt)}
                {#if syncBadge}
                  <span class="project-sync-badge status-{syncBadge.status}">
                    {projectSyncLabel(syncBadge)}
                  </span>
                {/if}
              </p>
              {#if transfer}
                <p
                  class={transfer.status === 'error'
                    ? 'project-transfer transfer-error'
                    : 'project-transfer'}
                  role={transfer.status === 'error' ? 'alert' : 'status'}
                  aria-live={transfer.status === 'error' ? 'assertive' : 'polite'}
                >
                  {transferSummary(transfer)}
                </p>
              {/if}
            </div>
            <div class="project-actions">
              <button
                class="button button-primary"
                type="button"
                onclick={() => onOpen(project.id)}
              >
                {t('Öffnen')}
              </button>
              <button
                class="button"
                type="button"
                onclick={() => handleExport(project)}
                disabled={exportingProjectId !== null}
                title={t('Projekt als .csfairy-Datei exportieren')}
              >
                <Icon name="download" />
                {exportingProjectId === project.id ? t('Exportiert …') : t('Exportieren')}
              </button>
              <button
                class="button button-danger icon-button"
                type="button"
                onclick={() => requestDelete(project)}
                aria-label={t('Projekt {name} löschen', { name: project.name })}
                title={t('Löschen')}
              >
                <Icon name="trash" />
              </button>
            </div>
          </li>
        {/each}
      </ul>
    {/if}
  </section>

  <section class="trash-section" aria-labelledby="trash-heading">
    <h2 id="trash-heading">{t('Papierkorb')}</h2>
    {#if trashError}
      <p class="page-message error" role="alert" aria-live="assertive">{trashError}</p>
    {/if}
    {#if trashEntries.length === 0}
      <p class="trash-empty">{t('Keine gelöschten Projekte.')}</p>
    {:else}
      <p class="trash-hint">
        {t('Die zuletzt gelöschten Projekte können wiederhergestellt werden (maximal 3, 30 Tage lang).')}
      </p>
      <ul class="trash-list">
        {#each trashItems as { entry, daysRemaining, expiringSoon } (entry.id)}
          <li class={expiringSoon ? 'trash-item trash-item-expiring' : 'trash-item'}>
            <div class="trash-item-body">
              <h3>{entry.project.name}</h3>
              <p>
                {t('Gelöscht am')}: {formatDate(entry.deletedAt)} · {entry.source === 'remote'
                  ? t('Auf anderem Gerät gelöscht')
                  : t('Lokal gelöscht')}
              </p>
              {#if daysRemaining !== null}
                <p
                  class={expiringSoon
                    ? 'trash-expiry trash-expiry-warning'
                    : 'trash-expiry'}
                >
                  {#if expiringSoon && daysRemaining > 0}
                    <strong>{t('Läuft bald ab')}:</strong>
                  {/if}
                  {trashExpiryLabel(daysRemaining)}
                </p>
              {/if}
            </div>
            <button
              class="button button-small"
              type="button"
              onclick={() => restoreTrashProject(entry)}
              disabled={restoringTrashId !== null}
            >
              {restoringTrashId === entry.id
                ? t('Wird wiederhergestellt …')
                : t('Wiederherstellen')}
            </button>
          </li>
        {/each}
      </ul>
    {/if}
  </section>

  <footer class="page-footer">
    <GitHubLink />
  </footer>

  <dialog
    class="import-dialog"
    bind:this={conflictDialog}
    aria-labelledby="import-dialog-heading"
    tabindex="-1"
    onclose={handleConflictClose}
  >
    {#if pendingImport}
      <div class="import-dialog-body">
        {#if conflictStep === 'confirm-replace'}
          <h2 id="import-dialog-heading">{t('Projekt wirklich ersetzen?')}</h2>
          <p>
            {t('Das vorhandene Projekt „{name}“ wird dauerhaft mit allen Bildern und dem Undo-/Redo-Verlauf gelöscht und durch die importierte Datei ersetzt.', { name: pendingImport.project.name })}
          </p>
          <p class="replace-warning">
            {t('Bist du dir wirklich sicher? Dies kann nicht rückgängig gemacht werden.')}
          </p>
          <div class="import-dialog-actions">
            <button
              class="button"
              type="button"
              onclick={() => (conflictStep = 'conflict')}
              disabled={importing}
            >
              {t('Zurück')}
            </button>
            <button
              class="button button-danger"
              type="button"
              onclick={() => commitImport('replace')}
              disabled={importing}
            >
              {importing ? t('Wird ersetzt …') : t('Ja, endgültig ersetzen')}
            </button>
          </div>
        {:else}
          <h2 id="import-dialog-heading">{t('Projekt bereits vorhanden')}</h2>
          <p>
            {t('Das Projekt „{name}“ ist bereits auf diesem Gerät vorhanden. Du kannst es ersetzen oder als Kopie importieren.', { name: pendingImport.project.name })}
          </p>
          <div class="import-dialog-actions">
            <button
              class="button"
              type="button"
              onclick={closeConflictDialog}
              disabled={importing}
            >
              {t('Abbrechen')}
            </button>
            <button
              class="button button-danger"
              type="button"
              onclick={() => (conflictStep = 'confirm-replace')}
              disabled={importing}
            >
              {t('Ersetzen')}
            </button>
            <button
              class="button button-primary"
              type="button"
              onclick={() => commitImport('copy')}
              disabled={importing}
            >
              {importing ? t('Wird importiert …') : t('Als Kopie importieren')}
            </button>
          </div>
        {/if}
      </div>
    {/if}
  </dialog>
  {#if deleteDialogOpen && pendingDelete}
    <ModalDialog
      title={t('Projekt löschen?')}
      class="delete-dialog"
      size="sm"
      onClose={closeDeleteDialog}
    >
      <p>
        {t('Das Projekt „{name}“ wird in den Papierkorb verschoben und kann dort wiederhergestellt werden (die letzten 3 gelöschten Projekte bleiben 30 Tage erhalten).', { name: pendingDelete.name })}
      </p>
      {#snippet footer()}
        <button class="button" type="button" onclick={closeDeleteDialog} disabled={deleting} data-autofocus>
          {t('Abbrechen')}
        </button>
        <button
          class="button button-danger"
          type="button"
          onclick={confirmDelete}
          disabled={deleting}
        >
          {deleting ? t('Wird gelöscht …') : t('Löschen')}
        </button>
      {/snippet}
    </ModalDialog>
  {/if}
</div>

<style>
  .projects-page {
    width: min(100% - 2rem, 64rem);
    margin: 0 auto;
    padding: var(--space-8) 0 3rem;
  }

  .page-header {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: var(--space-4);
  }

  .header-actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    align-items: center;
  }

  .page-footer {
    display: flex;
    justify-content: center;
    margin-top: var(--space-8);
    padding-top: var(--space-4);
    border-top: 1px solid var(--color-border);
  }

  .page-header h1 {
    margin: 0;
    font-size: var(--font-size-display);
  }

  .subtitle {
    margin: var(--space-1) 0 0;
    color: var(--color-text-muted);
  }

  .page-message {
    margin: var(--space-4) 0 0;
  }

  .status-message {
    position: fixed;
    right: 1rem;
    bottom: 1rem;
    z-index: 70;
    max-width: min(26rem, calc(100vw - 2rem));
    margin: 0;
    padding: 0.65rem 0.85rem;
    border: 1px solid var(--color-success-border);
    border-left: 4px solid var(--color-success);
    border-radius: var(--radius-sm);
    background: var(--color-surface);
    color: var(--color-text);
    box-shadow: var(--shadow-lg, 0 12px 32px rgb(0 0 0 / 35%));
    font-size: var(--font-size-sm);
    line-height: 1.35;
  }

  .create-panel,
  .project-card {
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface);
    box-shadow: var(--shadow-sm);
  }

  .create-panel {
    margin-top: var(--space-8);
    padding: var(--space-5);
  }

  h2 {
    margin: 0 0 var(--space-3);
    font-size: var(--font-size-lg);
  }

  .create-form {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
  }

  .create-form .input {
    flex: 1 1 16rem;
  }

  .create-submit {
    flex: 0 0 auto;
    min-width: 6.5rem;
  }

  .project-list {
    margin-top: var(--space-8);
  }

  .status-text,
  .empty-state {
    padding: var(--space-5);
    border: 1px dashed var(--color-border);
    border-radius: var(--radius-md);
    color: var(--color-text-muted);
  }

  .project-grid {
    display: grid;
    gap: var(--space-3);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .project-card {
    position: relative;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
    padding: 1.1rem var(--space-5);
    transition: border-color 120ms ease;
  }

  .project-card:has(.project-card-open:hover) {
    border-color: var(--color-accent);
  }

  .project-card-open {
    position: absolute;
    inset: 0;
    z-index: 1;
    padding: 0;
    border: 0;
    border-radius: inherit;
    background: transparent;
    cursor: pointer;
  }

  .project-card-open:focus-visible {
    outline: 2px solid var(--color-accent);
    outline-offset: -2px;
  }

  .project-card-body {
    min-width: 0;
    pointer-events: none;
  }

  .project-actions {
    position: relative;
    z-index: 2;
  }

  @media (min-width: 720px) {
    .project-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  .project-card h3 {
    margin: 0;
    overflow-wrap: anywhere;
    font-size: var(--font-size-md);
  }

  .project-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem 0.6rem;
    margin: var(--space-1) 0 0;
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
  }

  .project-sync-badge {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    padding: 0.1rem 0.45rem;
    border: 1px solid var(--color-border);
    border-radius: 999px;
    background: var(--color-bg);
    color: var(--color-text-muted);
    font-size: var(--font-size-xs);
    white-space: nowrap;
  }

  .project-sync-badge::before {
    content: '';
    width: 0.45rem;
    height: 0.45rem;
    border-radius: 999px;
    background: currentColor;
  }

  .project-sync-badge.status-synced {
    border-color: var(--color-success-border);
    background: var(--color-success-surface);
    color: var(--color-success);
  }

  .project-sync-badge.status-pending {
    border-color: var(--color-warning-border);
    background: var(--color-warning-surface);
    color: var(--color-warning);
  }

  .project-sync-badge.status-error,
  .project-sync-badge.status-conflict {
    border-color: var(--color-danger-border);
    background: var(--color-danger-surface);
    color: var(--color-danger);
  }

  .project-transfer {
    margin: 0.3rem 0 0;
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
    line-height: 1.35;
    overflow-wrap: anywhere;
  }

  .project-transfer.transfer-error {
    color: var(--color-danger);
  }

  .project-actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }

  .import-dialog {
    width: min(94vw, 30rem);
    padding: 0;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface);
    color: var(--color-text);
    box-shadow: var(--shadow-lg, 0 22px 60px rgb(0 0 0 / 40%));
  }

  .import-dialog::backdrop {
    background: rgb(20 20 20 / 52%);
  }

  .import-dialog-body {
    display: grid;
    gap: var(--space-3);
    padding: 1.1rem var(--space-5) var(--space-5);
  }

  .import-dialog h2 {
    margin: 0;
    font-size: var(--font-size-lg);
  }

  .import-dialog p {
    margin: 0;
    line-height: 1.4;
  }

  .replace-warning {
    color: var(--color-danger);
    font-weight: 600;
  }

  .import-dialog-actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: var(--space-2);
    margin-top: 0.35rem;
  }

  .trash-section {
    margin-top: 3rem;
    padding-top: var(--space-6);
    border-top: 1px solid var(--color-border);
  }

  .trash-empty {
    margin: 0;
    padding: var(--space-4) var(--space-5);
    border: 1px dashed var(--color-border);
    border-radius: var(--radius-md);
    color: var(--color-text-muted);
  }

  .trash-hint {
    margin: 0 0 var(--space-3);
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
  }

  .trash-list {
    display: grid;
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .trash-item {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    padding: 0.9rem var(--space-5);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface);
  }

  .trash-item-body {
    flex: 1 1 12rem;
    min-width: 0;
  }

  .trash-item h3 {
    margin: 0;
    overflow-wrap: anywhere;
    font-size: var(--font-size-md);
  }

  .trash-item p {
    margin: 0.2rem 0 0;
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
  }

  .trash-item.trash-item-expiring {
    border-color: var(--color-warning-border);
    background: var(--color-warning-surface);
    box-shadow: inset 4px 0 0 var(--color-warning);
  }

  .trash-item .trash-expiry-warning {
    color: var(--color-warning);
    font-weight: 600;
  }

  @media (max-width: 520px) {
    .status-message {
      left: 1rem;
      right: 1rem;
      max-width: none;
    }
  }
</style>
