<script lang="ts">
  import EditorView from './features/editor/EditorView.svelte';
  import ProjectsView from './features/projects/ProjectsView.svelte';
  import SyncConflictDialog from './features/sync/SyncConflictDialog.svelte';
  import PwaUpdateBanner from './ui/PwaUpdateBanner.svelte';
  import { pwaUpdateService } from './lib/pwa/update.svelte';
  import { IndexedDbProjectRepository } from './lib/storage/indexed-db-project-repository';
  import { SupabaseSyncService } from './lib/sync/supabase-sync-service.svelte';
  import { IndexedDbSyncOutbox } from './lib/sync/sync-outbox';
  import { SyncedProjectRepository } from './lib/sync/synced-project-repository';

  const localRepository = new IndexedDbProjectRepository();
  const outbox = new IndexedDbSyncOutbox();
  const syncService = new SupabaseSyncService(localRepository, outbox);
  const repository = new SyncedProjectRepository(localRepository, outbox, () =>
    syncService.queueChanged(),
  );
  let selectedProjectId = $state<string | null>(null);

  function openProject(projectId: string) {
    selectedProjectId = projectId;
  }

  function backToProjects() {
    selectedProjectId = null;
  }

  function handleConflictResolved(projectId: string) {
    if (selectedProjectId === projectId) selectedProjectId = null;
  }

  $effect(() => {
    if (selectedProjectId === null) pwaUpdateService.showPromptOnProjectsOverview();
  });
</script>

{#if selectedProjectId}
  {#key selectedProjectId}
    <EditorView projectId={selectedProjectId} {repository} {syncService} onBack={backToProjects} />
  {/key}
{:else}
  <ProjectsView {repository} {syncService} onOpen={openProject} />
{/if}

<SyncConflictDialog {syncService} onResolved={handleConflictResolved} />
<PwaUpdateBanner />
