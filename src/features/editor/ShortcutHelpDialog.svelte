<script lang="ts">
  import { t } from '../../lib/i18n.svelte';
  import ModalDialog from '../../ui/ModalDialog.svelte';

  interface Props {
    onClose: () => void;
  }

  let { onClose }: Props = $props();

  const shortcuts: ReadonlyArray<{
    id: string;
    group: string;
    items: ReadonlyArray<{ label: string; keys: ReadonlyArray<string> }>;
  }> = $derived([
    {
      id: 'history',
      group: t('Projekt und Verlauf'),
      items: [
        { label: t('Rückgängig'), keys: [t('Strg/⌘ + Z')] },
        {
          label: t('Wiederholen'),
          keys: [t('Strg/⌘ + Umschalt + Z'), t('Strg/⌘ + Y')],
        },
        { label: t('Kürzel-Hilfe öffnen'), keys: ['?'] },
        { label: t('Dialog oder aktiven Modus schließen'), keys: ['Esc'] },
      ],
    },
    {
      id: 'grid',
      group: t('Raster'),
      items: [
        {
          label: t('Ausgewählte dicke Linie oder Ecke verschieben'),
          keys: [t('Pfeiltasten'), t('Umschalt + Pfeiltasten')],
        },
        {
          label: t('Ausgewählte dicke Linie oder Wellenpunkt löschen'),
          keys: [t('Entf / Rücktaste')],
        },
      ],
    },
  ]);
</script>

<ModalDialog
  title={t('Tastaturkürzel')}
  subtitle={t('Diese Kürzel stehen im Editor zur Verfügung. In Eingabefeldern sind sie deaktiviert.')}
  class="shortcut-help-dialog"
  onClose={onClose}
>
  <div class="shortcut-groups">
    {#each shortcuts as section (section.id)}
      <section class="shortcut-section" aria-labelledby={`shortcut-${section.id}`}>
        <h3 id={`shortcut-${section.id}`}>{section.group}</h3>
        <dl class="shortcut-list">
          {#each section.items as item (item.label)}
            <div class="shortcut-row">
              <dt>{item.label}</dt>
              <dd>
                {#each item.keys as key, index (key)}
                  {#if index > 0}
                    <span class="shortcut-or">{t('oder')}</span>
                  {/if}
                  <kbd>{key}</kbd>
                {/each}
              </dd>
            </div>
          {/each}
        </dl>
      </section>
    {/each}
  </div>
  {#snippet footer()}
    <button class="button button-primary" type="button" onclick={onClose} data-autofocus>
      {t('Schließen')}
    </button>
  {/snippet}
</ModalDialog>

<style>
  .shortcut-groups {
    display: grid;
    gap: var(--space-4);
  }

  .shortcut-section {
    display: grid;
    gap: var(--space-2);
  }

  .shortcut-section h3 {
    margin: 0;
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
    font-weight: 700;
    letter-spacing: 0.03em;
    text-transform: uppercase;
  }

  .shortcut-list {
    display: grid;
    gap: var(--space-2);
    margin: 0;
  }

  .shortcut-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-bg);
  }

  .shortcut-row dt {
    min-width: 0;
    color: var(--color-text);
    font-size: var(--font-size-sm);
  }

  .shortcut-row dd {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1);
    margin: 0;
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
  }

  .shortcut-row kbd {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 1.9rem;
    padding: 0.15rem var(--space-2);
    border: 1px solid var(--color-border);
    border-bottom-width: 2px;
    border-radius: 0.35rem;
    background: var(--color-surface);
    color: var(--color-text);
    font-family: inherit;
    font-size: var(--font-size-xs);
    font-weight: 600;
    white-space: nowrap;
  }

  .shortcut-or {
    font-size: var(--font-size-xs);
  }

  @media (pointer: coarse) {
    .shortcut-row {
      align-items: flex-start;
      flex-direction: column;
    }
  }
</style>
