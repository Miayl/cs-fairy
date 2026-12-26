<script lang="ts">
  import { getProjectStepLabel, type ProjectStep } from '../domain/project/model';
  import { getLocale, t } from '../lib/i18n.svelte';
  import Icon from './Icon.svelte';

  interface Props {
    section?: ProjectStep;
  }

  type GuidePage = 'home' | ProjectStep;

  const GUIDE_PAGES: Record<GuidePage, { en: string; de: string }> = {
    home: { en: 'User', de: 'User-de' },
    images: { en: 'User-Images', de: 'User-Images-de' },
    gridding: { en: 'User-Grid', de: 'User-Grid-de' },
    tracing: { en: 'User-Assignment', de: 'User-Assignment-de' },
    marking: { en: 'User-Marking', de: 'User-Marking-de' },
    statistics: { en: 'User-Statistics', de: 'User-Statistics-de' },
    export: { en: 'User-Export', de: 'User-Export-de' },
  };

  const WIKI_BASE = 'https://github.com/Miayl/cs-fairy/wiki/';

  let { section }: Props = $props();

  const target = $derived.by(() => {
    const page = GUIDE_PAGES[section ?? 'home'];
    const locale = getLocale();
    const label = section
      ? t('Benutzerhandbuch zu {section} öffnen', {
          section: getProjectStepLabel(section),
        })
      : t('Benutzerhandbuch öffnen');
    return {
      href: `${WIKI_BASE}${locale === 'de' ? page.de : page.en}`,
      label,
    };
  });
</script>

<a
  class="button icon-button guide-link"
  href={target.href}
  target="_blank"
  rel="noopener noreferrer"
  aria-label={target.label}
  title={target.label}
>
  <Icon name="help" />
</a>

<style>
  .guide-link {
    color: var(--color-text);
    text-decoration: none;
  }
</style>
