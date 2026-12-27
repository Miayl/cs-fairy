<script lang="ts">
  import { t } from '../lib/i18n.svelte';
  import Icon from './Icon.svelte';
</script>

<a
  class="github-link"
  href="https://github.com/Miayl/cs-fairy/"
  target="_blank"
  rel="noopener noreferrer"
>
  <Icon name="github" />
  <span>{t('Quellcode auf GitHub')}</span>
</a>

<style>
  .github-link {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.45rem;
    min-height: 2.75rem;
    padding: 0.25rem 0.4rem;
    border-radius: var(--radius-sm);
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
    text-decoration: none;
  }

  .github-link:hover,
  .github-link:focus-visible {
    color: var(--color-accent);
    text-decoration: underline;
  }
</style>
