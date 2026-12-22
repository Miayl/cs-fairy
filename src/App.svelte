<script lang="ts">
  import EditorView from './features/editor/EditorView.svelte';
  import ProjectsView from './features/projects/ProjectsView.svelte';
  import { createProjectRepository } from './lib/storage';

  const repository = createProjectRepository();
  let selectedProjectId = $state<string | null>(null);

  function openProject(projectId: string) {
    selectedProjectId = projectId;
  }

  function backToProjects() {
    selectedProjectId = null;
  }
</script>

{#if selectedProjectId}
  {#key selectedProjectId}
    <EditorView projectId={selectedProjectId} {repository} onBack={backToProjects} />
  {/key}
{:else}
  <ProjectsView {repository} onOpen={openProject} />
{/if}
