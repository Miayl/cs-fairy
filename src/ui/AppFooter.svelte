<script lang="ts">
  import AppVersion from './AppVersion.svelte';
  import GitHubLink from './GitHubLink.svelte';
  import PwaInstallButton from './PwaInstallButton.svelte';
</script>

<div class="app-footer-links">
  <PwaInstallButton />
  <GitHubLink />
  <AppVersion />
</div>

<style>
  .app-footer-links {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: var(--space-2) var(--space-4);
    min-width: 0;
  }
</style>
