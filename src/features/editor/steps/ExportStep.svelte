<script lang="ts">
  import {
    type ChartExportMode,
    type ChartExportSummary,
    getChartExportSummaries,
    resolveChartExportMode,
  } from '../../../domain/project/export';
  import { getImageDisplayName, type Project } from '../../../domain/project/model';
  import { getLocale, t } from '../../../lib/i18n.svelte';
  import { buildProjectPdf, downloadProjectPdf } from '../../../lib/pdf/chart-pdf';
  import { buildProjectXsd, downloadProjectXsd } from '../../../lib/xsd/chart-xsd';
  import type { ProjectRepository } from '../../../lib/storage/project-repository';
  import Icon from '../../../ui/Icon.svelte';
  import { createMediaQuery } from '../../../ui/media-query.svelte.ts';

  interface Props {
    project: Project;
    repository: ProjectRepository;
    onOpenImages?: () => void;
  }

  let { project, repository, onOpenImages }: Props = $props();

  const summaries = $derived(getChartExportSummaries(project));
  const compactExportQuery = createMediaQuery('(max-width: 900px), (pointer: coarse)');
  const compactExport = $derived(compactExportQuery.current);
  const locale = $derived(getLocale() === 'de' ? 'de-DE' : 'en-US');
  const numberFormatter = $derived(new Intl.NumberFormat(locale));

  let exporting = $state(false);
  let exportingXsd = $state(false);
  let statusMessage = $state<string | null>(null);
  let errorMessage = $state<string | null>(null);
  let imageModes = $state<Record<string, ChartExportMode>>({});
  const exportableCount = $derived(summaries.filter((summary) => summary.completeGrid).length);
  const hasAssignments = $derived(
    project.assignments.some((assignment) => assignment.cells.length > 0),
  );

  function formatNumber(value: number): string {
    return numberFormatter.format(value);
  }

  function imageMode(summary: ChartExportSummary): ChartExportMode {
    return resolveChartExportMode(summary, imageModes[summary.image.id]);
  }

  function setImageMode(imageId: string, mode: ChartExportMode): void {
    imageModes = { ...imageModes, [imageId]: mode };
  }

  const incompleteGridCount = $derived(summaries.filter((summary) => !summary.completeGrid).length);
  const openCellsChartCount = $derived(
    summaries.filter((summary) => summary.completeGrid && !summary.fullyAssigned).length,
  );
  const gridExportCount = $derived(
    summaries.filter((summary) => summary.completeGrid && imageMode(summary) === 'grid').length,
  );
  const imageExportCount = $derived(
    summaries.filter((summary) => summary.completeGrid && imageMode(summary) === 'image').length,
  );
  const summaryCountLabel = $derived(
    summaries.length === 1
      ? t('1 Stickvorlage')
      : t('{count} Stickvorlagen', { count: formatNumber(summaries.length) }),
  );
  const modeSummaryText = $derived.by(() => {
    const parts: string[] = [];
    if (gridExportCount > 0) parts.push(t('{count} als Raster', { count: gridExportCount }));
    if (imageExportCount > 0) parts.push(t('{count} als Bild', { count: imageExportCount }));
    if (incompleteGridCount > 0) {
      parts.push(
        t('{count} ohne vollständiges Raster', { count: incompleteGridCount }),
      );
    }
    return parts.length > 0 ? parts.join(' · ') : t('Keine exportierbaren Stickvorlagen');
  });
  const pdfSummaryLabel = $derived.by(() => {
    if (exportableCount === 0) return t('PDF nicht verfügbar – kein vollständiges Raster');
    if (exportableCount === summaries.length) {
      return t('PDF bereit für alle {count} Stickvorlagen', {
        count: formatNumber(summaries.length),
      });
    }
    return t('PDF bereit für {ready} von {total} Stickvorlagen', {
      ready: formatNumber(exportableCount),
      total: formatNumber(summaries.length),
    });
  });
  const xsdSummaryLabel = $derived.by(() => {
    if (summaries.length === 0) return '';
    if (!hasAssignments) return t('XSD benötigt mindestens eine Zuordnung');
    if (incompleteGridCount > 0) {
      return t('XSD unvollständig – {count} ohne vollständiges Raster', {
        count: incompleteGridCount,
      });
    }
    if (openCellsChartCount > 0) {
      return t('XSD unvollständig – {count} mit offenen Kästchen', {
        count: openCellsChartCount,
      });
    }
    return t('XSD vollständig');
  });
  const xsdSummaryReady = $derived(
    summaries.length > 0 &&
      hasAssignments &&
      incompleteGridCount === 0 &&
      openCellsChartCount === 0,
  );

  function exportErrorMessage(error: unknown, messageKey: string): string {
    const detail = error instanceof Error && error.message ? ` ${error.message}` : '';
    return `${t(messageKey)}${detail}`;
  }

  function exportXsd(): void {
    if (!hasAssignments || exporting || exportingXsd) return;
    exportingXsd = true;
    statusMessage = null;
    errorMessage = null;
    try {
      const xsd = buildProjectXsd({ project });
      downloadProjectXsd(xsd.bytes, xsd.fileName);
      statusMessage = t('XSD „{name}“ wurde exportiert.', {
        name: xsd.fileName,
      });
    } catch (error) {
      console.error('Failed to export project XSD', error);
      errorMessage = exportErrorMessage(error, 'XSD konnte nicht erstellt werden.');
    } finally {
      exportingXsd = false;
    }
  }

  async function exportPdf(): Promise<void> {
    if (exportableCount === 0 || exporting || exportingXsd) return;
    exporting = true;
    statusMessage = null;
    errorMessage = null;
    try {
      const pdf = await buildProjectPdf({
        project,
        repository,
        modes: imageModes,
      });
      downloadProjectPdf(pdf.bytes, pdf.fileName);
      statusMessage = t('PDF „{name}“ wurde exportiert.', {
        name: pdf.fileName,
      });
    } catch (error) {
      console.error('Failed to export chart PDF', error);
      errorMessage = exportErrorMessage(error, 'PDF konnte nicht erstellt werden.');
    } finally {
      exporting = false;
    }
  }
</script>

{#snippet exportActions()}
  <div class="export-actions">
    <button
      class="button button-primary export-all-button"
      type="button"
      onclick={exportPdf}
      disabled={exportableCount === 0 || exporting || exportingXsd}
      title={t('PDF mit allen Chartbildern exportieren')}
    >
      <Icon name="download" />
      {exporting ? t('PDF wird erstellt …') : t('PDF exportieren')}
    </button>
    <button
      class="button export-all-button"
      type="button"
      onclick={exportXsd}
      disabled={!hasAssignments || exporting || exportingXsd}
      aria-describedby={!hasAssignments ? 'xsd-export-hint' : undefined}
      title={hasAssignments
        ? t('XSD mit allen Chartbildern exportieren')
        : t('Für den XSD-Export muss zuerst mindestens ein Kästchen zugeordnet werden.')}
    >
      <Icon name="download" />
      {exportingXsd ? t('XSD wird erstellt …') : t('XSD exportieren')}
    </button>
  </div>
{/snippet}

<div class={compactExport && summaries.length > 0 ? 'export-step has-mobile-actions' : 'export-step'}>
  <section class="export-panel" aria-labelledby="export-heading">
    <div class="export-panel-header">
      <div>
        <h2 id="export-heading">{t('Export')}</h2>
        <p class="export-hint">
          {t('Alle Stickvorlagen kommen in eine PDF. Passen Legende und erstes Chart gemeinsam auf Seite 1, teilen sie sich diese; sonst bleibt die Legende allein. Vollständig zugeordnete Charts werden als sauberes Symbolraster exportiert, sonst als begradigtes Bild.')}
        </p>
        <p class="export-hint">
          {t('Die XSD fasst alle Chartbilder des Projekts in einer Datei zusammen.')}
        </p>
      </div>
      {#if summaries.length > 0 && !compactExport}
        {@render exportActions()}
      {/if}
    </div>

    {#if summaries.length > 0}
      <section
        class="export-preflight"
        aria-label={t('Export-Übersicht')}
      >
        <div class="export-preflight-line">
          <strong class="export-preflight-count">{summaryCountLabel}</strong>
          <span class="export-preflight-modes">{modeSummaryText}</span>
        </div>
        <div class="export-preflight-badges">
          <span class={exportableCount > 0 ? 'export-preflight-badge ready' : 'export-preflight-badge'}>
            {pdfSummaryLabel}
          </span>
          <span class={xsdSummaryReady ? 'export-preflight-badge ready' : 'export-preflight-badge warning'}>
            {xsdSummaryLabel}
          </span>
        </div>
      </section>
    {/if}

    {#if summaries.length > 0 && !hasAssignments}
      <p id="xsd-export-hint" class="export-action-hint" role="status" aria-live="polite">
        {t('Für den XSD-Export muss zuerst mindestens ein Kästchen zugeordnet werden.')}
      </p>
    {/if}

    {#if errorMessage}
      <p class="error" role="alert" aria-live="assertive">{errorMessage}</p>
    {/if}
    {#if statusMessage}
      <p class="export-status" role="status" aria-live="polite">{statusMessage}</p>
    {/if}

    {#if summaries.length === 0}
      <div class="export-empty">
        <p>{t('Für den Export wird zuerst eine Stickvorlage benötigt.')}</p>
        {#if onOpenImages}
          <button class="button button-primary button-small" type="button" onclick={onOpenImages}>
            {t('Zu den Bildern')}
          </button>
        {/if}
      </div>
    {:else}
      <ul class="export-list">
        {#each summaries as summary (summary.image.id)}
          <li
            class="export-item"
            data-mode={!summary.completeGrid ? 'missing' : imageMode(summary)}
          >
            <div class="export-item-info">
              <div class="export-item-title">
                <strong>{getImageDisplayName(summary.image)}</strong>
                {#if summary.grid}
                  <span class="export-grid-size">
                    {t('{columns} × {rows} Kästchen', {
                      columns: formatNumber(summary.grid.columns),
                      rows: formatNumber(summary.grid.rows),
                    })}
                  </span>
                {/if}
              </div>
              {#if !summary.completeGrid}
                <span class="export-badge missing">{t('Raster unvollständig')}</span>
                <p class="export-item-hint export-xsd-warning">
                  {t('Für den PDF-Export wird zuerst im Schritt „Raster“ ein vollständiges Raster benötigt; dieses Bild wird nicht exportiert und die XSD bleibt unvollständig.')}
                </p>
              {:else if summary.fullyAssigned}
                <div
                  class="export-mode-choice"
                  role="group"
                  aria-label={t('Darstellung für {name}', {
                    name: getImageDisplayName(summary.image),
                  })}
                >
                  <span class="export-mode-label">{t('Exportieren als:')}</span>
                  <div class="export-mode-buttons">
                    <button
                      class={imageMode(summary) === 'grid'
                        ? 'button button-small active-toggle'
                        : 'button button-small'}
                      type="button"
                      aria-pressed={imageMode(summary) === 'grid'}
                      onclick={() => setImageMode(summary.image.id, 'grid')}
                    >
                      {t('Sauberes Raster')}
                    </button>
                    <button
                      class={imageMode(summary) === 'image'
                        ? 'button button-small active-toggle'
                        : 'button button-small'}
                      type="button"
                      aria-pressed={imageMode(summary) === 'image'}
                      onclick={() => setImageMode(summary.image.id, 'image')}
                    >
                      {t('Begradigtes Bild')}
                    </button>
                  </div>
                  <p class="export-item-hint">
                    {imageMode(summary) === 'grid'
                      ? t('Alle Kästchen sind zugeordnet – das PDF enthält ein erzeugtes Raster mit Symbolen.')
                      : t('Alle Kästchen sind zugeordnet – das PDF enthält das begradigte Bild.')}
                  </p>
                </div>
              {:else}
                <span class="export-badge image">{t('Begradigtes Bild')}</span>
                <p class="export-item-hint export-xsd-warning">
                  {t('Noch {unassigned} von {total} Kästchen sind nicht zugeordnet – das PDF enthält das begradigte Bild und die XSD ist unvollständig.', {
                    unassigned: formatNumber(summary.unassignedCells),
                    total: formatNumber(summary.totalCells),
                  })}
                </p>
              {/if}
            </div>
          </li>
        {/each}
      </ul>
    {/if}
  </section>
  {#if summaries.length > 0 && compactExport}
    <div class="export-action-bar" aria-label={t('Export-Aktionen')}>
      {@render exportActions()}
    </div>
  {/if}
</div>

<style>
  .export-step {
    display: grid;
    gap: var(--space-4);
  }

  .export-panel {
    display: grid;
    gap: 0.85rem;
    padding: var(--space-4);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface);
    box-shadow: var(--shadow-sm);
  }

  .export-panel-header {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: var(--space-3);
  }

  .export-panel-header > div:first-child {
    flex: 1 1 20rem;
    min-width: 0;
  }

  .export-all-button {
    flex: 0 0 auto;
    min-height: 2.5rem;
  }

  .export-panel h2 {
    margin: 0;
    font-size: var(--font-size-lg);
  }

  .export-action-hint {
    margin: 0;
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
    line-height: 1.4;
  }

  .export-preflight {
    display: grid;
    gap: 0.4rem;
    padding: 0.6rem 0.7rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-bg);
  }

  .export-preflight-line {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.3rem 0.55rem;
  }

  .export-preflight-count {
    color: var(--color-text);
    font-size: var(--font-size-sm);
  }

  .export-preflight-modes {
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
  }

  .export-preflight-badges {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
  }

  .export-preflight-badge {
    display: inline-flex;
    align-items: center;
    padding: 0.14rem 0.5rem;
    border: 1px solid var(--color-border);
    border-radius: 999px;
    background: var(--color-surface);
    color: var(--color-text-muted);
    font-size: var(--font-size-xs);
    font-weight: 600;
    line-height: 1.35;
  }

  .export-preflight-badge.ready {
    border-color: color-mix(in srgb, var(--color-accent) 50%, var(--color-border));
    background: color-mix(in srgb, var(--color-accent) 12%, var(--color-surface));
    color: var(--color-text);
  }

  .export-preflight-badge.warning {
    border-color: var(--color-warning-border);
    background: var(--color-warning-surface);
    color: var(--color-warning);
  }

  .export-action-bar {
    display: none;
  }

  .export-hint,
  .export-item-hint,
  .export-xsd-warning,
  .export-empty,
  .export-status {
    margin: 0.3rem 0 0;
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
    line-height: 1.4;
  }

  .export-empty {
    display: grid;
    justify-items: start;
    gap: var(--space-3);
    padding: var(--space-4);
    border: 1px dashed var(--color-border);
    border-radius: var(--radius-sm);
  }

  .export-empty p {
    margin: 0;
  }

  .export-status {
    color: var(--color-success);
  }

  .export-xsd-warning {
    padding: var(--space-2);
    border-left: 3px solid var(--color-warning);
    border-radius: var(--radius-sm);
    background: var(--color-warning-surface);
    color: var(--color-warning);
  }

  .export-list {
    display: grid;
    gap: 0.65rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .export-item {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    padding: 0.8rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-bg);
  }

  .export-item-info {
    display: grid;
    flex: 1 1 18rem;
    gap: 0.3rem;
    min-width: 0;
  }

  .export-item-title {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--space-2);
    min-width: 0;
  }

  .export-item-title strong {
    overflow-wrap: anywhere;
  }

  .export-grid-size {
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
    font-variant-numeric: tabular-nums;
  }

  .export-badge {
    justify-self: start;
    padding: 0.12rem var(--space-2);
    border: 1px solid currentColor;
    border-radius: 999px;
    font-size: var(--font-size-xs);
    font-weight: 700;
  }

  .export-badge.image {
    border-style: dashed;
    color: var(--color-text);
  }

  .export-badge.missing {
    border-style: dotted;
    color: var(--color-danger);
  }

  .export-mode-choice {
    display: grid;
    gap: 0.35rem;
    justify-items: start;
  }

  .export-mode-label {
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
  }

  .export-mode-buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
  }

  .export-actions {
    display: flex;
    flex: 0 0 auto;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: var(--space-2);
    margin-left: auto;
  }

  @media (max-width: 900px), (pointer: coarse) {
    .export-step.has-mobile-actions {
      padding-bottom: 5.75rem;
    }

    .export-action-bar {
      position: fixed;
      right: 0;
      bottom: 0;
      left: 0;
      z-index: 40;
      display: block;
      padding: 0.55rem 0.85rem calc(0.55rem + env(safe-area-inset-bottom));
      border-top: 1px solid var(--color-border);
      background: color-mix(in srgb, var(--color-surface) 96%, transparent);
      box-shadow: 0 -8px 24px rgb(0 0 0 / 18%);
      backdrop-filter: blur(8px);
    }

    .export-action-bar .export-actions {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 0.5rem;
      margin-left: 0;
    }

    .export-action-bar .export-all-button {
      width: 100%;
      min-height: 2.75rem;
    }
  }

  @media (max-width: 600px) {
    .export-all-button {
      width: 100%;
    }
  }
</style>
