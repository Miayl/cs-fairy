<script lang="ts">
  import { onMount } from 'svelte';
  import { createProject, type Project } from '../../domain/project/model';
  import { createEmptyHistory } from '../../lib/history/project-history';
  import type { ProjectRepository } from '../../lib/storage/project-repository';
  import Icon from '../../ui/Icon.svelte';

  interface Props {
    repository: ProjectRepository;
    onOpen: (projectId: string) => void;
  }

  let { repository, onOpen }: Props = $props();

  let projects = $state<Project[]>([]);
  let loading = $state(true);
  let errorMessage = $state<string | null>(null);
  let newProjectName = $state('');
  let creating = $state(false);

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

    try {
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
</script>

<div class="projects-page">
  <header class="page-header">
    <div>
      <h1>Cross Stitch Fairy</h1>
      <p class="subtitle">Cross-Stitch-Charts digitalisieren</p>
    </div>
  </header>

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
        class="button button-primary"
        type="submit"
        disabled={creating || newProjectName.trim().length === 0}
      >
        <Icon name="plus" />
        {creating ? 'Wird angelegt …' : 'Projekt anlegen'}
      </button>
    </form>
    {#if errorMessage}
      <p class="error" role="alert">{errorMessage}</p>
    {/if}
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
</div>

<style>
  .projects-page {
    width: min(100% - 2rem, 64rem);
    margin: 0 auto;
    padding: 2rem 0 3rem;
  }

  .page-header h1 {
    margin: 0;
    font-size: clamp(2rem, 5vw, 2.75rem);
  }

  .subtitle {
    margin: 0.25rem 0 0;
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
</style>
