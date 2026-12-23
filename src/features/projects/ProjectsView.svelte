<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { isProjectNameTaken } from '../../domain/project/project-name';
  import { createProject, type Project } from '../../domain/project/model';
  import { createEmptyHistory } from '../../lib/history/project-history';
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
  import type { ProjectRepository } from '../../lib/storage/project-repository';
  import type { SupabaseSyncService } from '../../lib/sync/supabase-sync-service.svelte.ts';
  import Icon from '../../ui/Icon.svelte';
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
  let pendingImport = $state.raw<ProjectArchiveData | null>(null);
  let conflictStep = $state<'conflict' | 'confirm-replace'>('conflict');

  const dateFormatter = new Intl.DateTimeFormat('de-DE', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  onMount(() => {
    void loadProjects();
  });

  async function loadProjects(): Promise<void> {
    loading = true;
    errorMessage = null;

    try {
      projects = await repository.listProjects();
    } catch (error) {
      console.error('Failed to load projects', error);
      errorMessage = 'Projekte konnten nicht geladen werden.';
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
        errorMessage = `Ein Projekt mit dem Namen „${name}“ existiert bereits.`;
        return;
      }
      const project = createProject(name);
      await repository.saveEditorState(project, createEmptyHistory(project.id));
      newProjectName = '';
      onOpen(project.id);
    } catch (error) {
      console.error('Failed to create project', error);
      errorMessage = 'Projekt konnte nicht angelegt werden.';
    } finally {
      creating = false;
    }
  }

  async function deleteProject(project: Project): Promise<void> {
    const confirmed = window.confirm(`Projekt „${project.name}“ wirklich löschen?`);
    if (!confirmed) return;

    errorMessage = null;
    try {
      await repository.deleteProject(project.id);
      projects = projects.filter((candidate) => candidate.id !== project.id);
    } catch (error) {
      console.error('Failed to delete project', error);
      errorMessage = 'Projekt konnte nicht gelöscht werden.';
    }
  }

  function formatDate(timestamp: string): string {
    return dateFormatter.format(new Date(timestamp));
  }

  function errorText(error: unknown, fallback: string): string {
    return error instanceof Error && error.message ? error.message : fallback;
  }

  async function refreshProjects(): Promise<void> {
    projects = await repository.listProjects();
  }

  async function handleExport(project: Project): Promise<void> {
    if (exportingProjectId) return;
    exportingProjectId = project.id;
    errorMessage = null;
    statusMessage = null;
    try {
      const archive = await exportProjectToArchive(repository, project);
      downloadProjectArchive(archive.bytes, archive.fileName);
      statusMessage = `Projekt „${project.name}“ wurde exportiert.`;
    } catch (error) {
      console.error('Failed to export project', error);
      errorMessage = errorText(error, 'Projekt konnte nicht exportiert werden.');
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
        await tick();
        conflictDialog?.showModal();
      } else {
        const imported = await importProjectArchive(repository, archive, 'new');
        await refreshProjects();
        statusMessage = `Projekt „${imported.name}“ wurde importiert.`;
      }
    } catch (error) {
      console.error('Failed to import project', error);
      errorMessage = errorText(error, 'Projekt konnte nicht importiert werden.');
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
          ? `Projekt „${imported.name}“ wurde als Kopie importiert.`
          : `Projekt „${imported.name}“ wurde importiert.`;
    } catch (error) {
      console.error('Failed to import project', error);
      closeConflictDialog();
      errorMessage = errorText(error, 'Projekt konnte nicht importiert werden.');
    } finally {
      importing = false;
    }
  }

  function closeConflictDialog(): void {
    if (conflictDialog?.open) conflictDialog.close();
    pendingImport = null;
    conflictStep = 'conflict';
  }

  function handleConflictClose(): void {
    pendingImport = null;
    conflictStep = 'conflict';
  }

  $effect(() => {
    if (syncService.dataVersion > 0) {
      void repository.listProjects().then((nextProjects) => {
        projects = nextProjects;
      });
    }
  });
</script>

<div class="projects-page">
  <header class="page-header">
    <div>
      <h1>Cross Stitch Fairy</h1>
      <p class="subtitle">Kreuzstichvorlagen digitalisieren</p>
    </div>
    <div class="header-actions">
      <SyncControl {syncService} />
      <button class="button" type="button" onclick={openImportPicker} disabled={importing}>
        <Icon name="upload" />
        {importing ? 'Wird importiert …' : 'Projekt importieren'}
      </button>
      <input
        class="sr-only"
        type="file"
        accept=".csfairy,application/zip"
        aria-label="Projektdatei auswählen"
        bind:this={importInput}
        onchange={handleImportInput}
      />
    </div>
  </header>

  {#if errorMessage}
    <p class="page-message error" role="alert">{errorMessage}</p>
  {/if}
  {#if statusMessage}
    <p class="page-message status-message" role="status">{statusMessage}</p>
  {/if}

  <section class="create-panel" aria-labelledby="create-heading">
    <h2 id="create-heading">Neues Projekt</h2>
    <form class="create-form" onsubmit={handleCreate}>
      <label class="sr-only" for="project-name">Projektname</label>
      <input
        id="project-name"
        class="input"
        type="text"
        placeholder="Projektname"
        maxlength="120"
        autocomplete="off"
        bind:value={newProjectName}
      />
      <button
        class="button button-primary icon-button"
        type="submit"
        disabled={creating || newProjectName.trim().length === 0}
        aria-label={creating ? 'Projekt wird angelegt' : 'Projekt anlegen'}
        title="Projekt anlegen"
      >
        <Icon name="plus" />
      </button>
    </form>
  </section>

  <section class="project-list" aria-labelledby="projects-heading">
    <h2 id="projects-heading">Projekte</h2>

    {#if loading}
      <p class="status-text">Projekte werden geladen …</p>
    {:else if projects.length === 0}
      <div class="empty-state">Noch keine Projekte. Lege oben dein erstes Projekt an.</div>
    {:else}
      <ul class="project-grid">
        {#each projects as project (project.id)}
          <li class="project-card">
            <div class="project-card-body">
              <h3>{project.name}</h3>
              <p class="project-meta">Zuletzt bearbeitet: {formatDate(project.updatedAt)}</p>
            </div>
            <div class="project-actions">
              <button
                class="button button-primary"
                type="button"
                onclick={() => onOpen(project.id)}
              >
                Öffnen
              </button>
              <button
                class="button"
                type="button"
                onclick={() => handleExport(project)}
                disabled={exportingProjectId !== null}
                title="Projekt als .csfairy-Datei exportieren"
              >
                <Icon name="download" />
                {exportingProjectId === project.id ? 'Exportiert …' : 'Exportieren'}
              </button>
              <button
                class="button button-danger icon-button"
                type="button"
                onclick={() => deleteProject(project)}
                aria-label={`Projekt ${project.name} löschen`}
                title="Löschen"
              >
                <Icon name="trash" />
              </button>
            </div>
          </li>
        {/each}
      </ul>
    {/if}
  </section>

  <dialog
    class="import-dialog"
    bind:this={conflictDialog}
    aria-labelledby="import-dialog-heading"
    onclose={handleConflictClose}
  >
    {#if pendingImport}
      <div class="import-dialog-body">
        {#if conflictStep === 'confirm-replace'}
          <h2 id="import-dialog-heading">Projekt wirklich ersetzen?</h2>
          <p>
            Das vorhandene Projekt „{pendingImport.project.name}“ wird dauerhaft mit allen Bildern und
            dem Undo-/Redo-Verlauf gelöscht und durch die importierte Datei ersetzt.
          </p>
          <p class="replace-warning">
            Bist du dir wirklich sicher? Dies kann nicht rückgängig gemacht werden.
          </p>
          <div class="import-dialog-actions">
            <button
              class="button"
              type="button"
              onclick={() => (conflictStep = 'conflict')}
              disabled={importing}
            >
              Zurück
            </button>
            <button
              class="button button-danger"
              type="button"
              onclick={() => commitImport('replace')}
              disabled={importing}
            >
              {importing ? 'Wird ersetzt …' : 'Ja, endgültig ersetzen'}
            </button>
          </div>
        {:else}
          <h2 id="import-dialog-heading">Projekt bereits vorhanden</h2>
          <p>
            Das Projekt „{pendingImport.project.name}“ ist bereits auf diesem Gerät vorhanden. Du
            kannst es ersetzen oder als Kopie importieren.
          </p>
          <div class="import-dialog-actions">
            <button
              class="button"
              type="button"
              onclick={closeConflictDialog}
              disabled={importing}
            >
              Abbrechen
            </button>
            <button
              class="button button-danger"
              type="button"
              onclick={() => (conflictStep = 'confirm-replace')}
              disabled={importing}
            >
              Ersetzen
            </button>
            <button
              class="button button-primary"
              type="button"
              onclick={() => commitImport('copy')}
              disabled={importing}
            >
              {importing ? 'Wird importiert …' : 'Als Kopie importieren'}
            </button>
          </div>
        {/if}
      </div>
    {/if}
  </dialog>
</div>

<style>
  .projects-page {
    width: min(100% - 2rem, 64rem);
    margin: 0 auto;
    padding: 2rem 0 3rem;
  }

  .page-header {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
  }

  .header-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
  }

  .page-header h1 {
    margin: 0;
    font-size: clamp(2rem, 5vw, 2.75rem);
  }

  .subtitle {
    margin: 0.25rem 0 0;
    color: var(--color-text-muted);
  }

  .page-message {
    margin: 1rem 0 0;
  }

  .status-message {
    color: var(--color-text-muted);
  }

  .create-panel,
  .project-card {
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface);
    box-shadow: var(--shadow-sm);
  }

  .create-panel {
    margin-top: 2rem;
    padding: 1.25rem;
  }

  h2 {
    margin: 0 0 0.75rem;
    font-size: 1.15rem;
  }

  .create-form {
    display: flex;
    flex-wrap: wrap;
    gap: 0.75rem;
  }

  .create-form .input {
    flex: 1 1 16rem;
  }

  .project-list {
    margin-top: 2rem;
  }

  .status-text,
  .empty-state {
    padding: 1.25rem;
    border: 1px dashed var(--color-border);
    border-radius: var(--radius-md);
    color: var(--color-text-muted);
  }

  .project-grid {
    display: grid;
    gap: 0.75rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .project-card {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding: 1.1rem 1.25rem;
  }

  .project-card-body {
    min-width: 0;
  }

  .project-card h3 {
    margin: 0;
    overflow-wrap: anywhere;
    font-size: 1.05rem;
  }

  .project-meta {
    margin: 0.25rem 0 0;
    color: var(--color-text-muted);
    font-size: 0.9rem;
  }

  .project-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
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
    gap: 0.75rem;
    padding: 1.1rem 1.25rem 1.25rem;
  }

  .import-dialog h2 {
    margin: 0;
    font-size: 1.1rem;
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
    gap: 0.5rem;
    margin-top: 0.35rem;
  }
</style>
