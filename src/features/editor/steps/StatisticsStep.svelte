<script lang="ts">
  import type { ImageGrid } from '../../../domain/gridding/model';
  import type {
    ImageMarking,
    MarkingActivityDay,
    ProjectImage,
  } from '../../../domain/project/model';
  import { getProjectStatistics, RECENT_DAY_COUNT } from '../../../domain/project/statistics';
  import { getLocale, t } from '../../../lib/i18n.svelte';

  interface Props {
    images: ProjectImage[];
    grids: ImageGrid[];
    markings: ImageMarking[];
    markingActivity: MarkingActivityDay[];
  }

  let { images, grids, markings, markingActivity }: Props = $props();

  const stats = $derived(
    getProjectStatistics({ images, grids, markings, markingActivity }),
  );
  const progressPercent = $derived(Math.min(100, Math.max(0, stats.completionPercent)));
  const locale = $derived(getLocale() === 'de' ? 'de-DE' : 'en-US');
  const numberFormatter = $derived(new Intl.NumberFormat(locale));
  const decimalFormatter = $derived(new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }));
  const dateFormatter = $derived(new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }));
  const shortDateFormatter = $derived(
    new Intl.DateTimeFormat(locale, { day: '2-digit', month: '2-digit' }),
  );
  const recentMax = $derived(
    Math.max(1, ...stats.recentDays.map((day) => Math.max(day.marked, day.unmarked))),
  );

  function formatNumber(value: number): string {
    return numberFormatter.format(value);
  }

  function formatDecimal(value: number): string {
    return decimalFormatter.format(value);
  }

  function formatPercent(value: number): string {
    return `${decimalFormatter.format(value)} %`;
  }

  function parseDateKey(dateKey: string): Date {
    const [year, month, day] = dateKey.split('-').map(Number);
    return new Date(year ?? 1970, (month ?? 1) - 1, day ?? 1);
  }

  function formatDate(dateKey: string): string {
    return dateFormatter.format(parseDateKey(dateKey));
  }

  function formatShortDate(dateKey: string): string {
    return shortDateFormatter.format(parseDateKey(dateKey));
  }

  function formatDays(count: number): string {
    return count === 1 ? t('1 Tag') : t('{count} Tage', { count: formatNumber(count) });
  }

  function todayDetails(): string {
    if (stats.todayMarked === 0 && stats.todayUnmarked === 0) {
      return t('Noch keine Aktivität');
    }
    if (stats.todayUnmarked > 0) {
      return t('{count} entfernt', { count: formatNumber(stats.todayUnmarked) });
    }
    return formatDate(stats.today);
  }

  function barPercent(day: MarkingActivityDay): number {
    if (day.marked <= 0) return 0;
    return Math.max(6, (day.marked / recentMax) * 100);
  }

  function dayLabel(day: MarkingActivityDay): string {
    const parts = [formatDate(day.date)];
    if (day.marked > 0) {
      parts.push(t('{count} markiert', { count: formatNumber(day.marked) }));
    }
    if (day.unmarked > 0) {
      parts.push(t('{count} entfernt', { count: formatNumber(day.unmarked) }));
    }
    if (day.marked === 0 && day.unmarked === 0) {
      parts.push(t('0 Stiche'));
    }
    return parts.join(' · ');
  }

  const projectionText = $derived.by(() => {
    if (stats.totalStitches === 0) return '';
    if (stats.remainingStitches === 0) {
      return t('Alle Stiche sind markiert – geschafft!');
    }
    if (stats.averageMarkedPerActiveDay <= 0 || stats.estimatedRemainingActiveDays === null) {
      return t('Markiere Stiche, um eine Hochrechnung zu erhalten.');
    }
    if (stats.estimatedRemainingActiveDays === 1) {
      return t('Bei deinem Durchschnitt noch ca. 1 aktiven Tag.');
    }
    return t('Bei deinem Durchschnitt noch ca. {count} aktive Tage.', {
      count: formatNumber(stats.estimatedRemainingActiveDays),
    });
  });
</script>

{#if stats.totalStitches === 0}
  <section class="statistics-panel empty-panel" aria-labelledby="statistics-empty-heading">
    <h2 id="statistics-empty-heading">{t('Statistiken')}</h2>
    <p class="statistics-empty">
      {t('Für die Statistiken wird zuerst im Schritt „Raster“ ein vollständiges Raster benötigt.')}
    </p>
  </section>
{:else}
  <div class="statistics-step">
    <section class="statistics-panel" aria-labelledby="statistics-progress-heading">
      <div class="panel-header">
        <div>
          <h2 id="statistics-progress-heading">{t('Gesamtfortschritt')}</h2>
          <p class="statistics-hint">
            {t('Fortschritt über alle Stickvorlagen mit vollständigem Raster.')}
          </p>
        </div>
        <strong class="progress-percent">{formatPercent(stats.completionPercent)}</strong>
      </div>
      <div
        class="progress-track"
        role="progressbar"
        aria-label={t('Gesamtfortschritt')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(progressPercent)}
      >
        <div class="progress-fill" style={`width: ${progressPercent}%`}></div>
      </div>
      <div class="summary-grid">
        <article class="summary-card summary-marked">
          <span class="summary-label">{t('Markierte Stiche')}</span>
          <strong class="summary-value">{formatNumber(stats.markedStitches)}</strong>
        </article>
        <article class="summary-card summary-remaining">
          <span class="summary-label">{t('Übrige Stiche')}</span>
          <strong class="summary-value">{formatNumber(stats.remainingStitches)}</strong>
        </article>
        <article class="summary-card summary-total">
          <span class="summary-label">{t('Gesamtstiche')}</span>
          <strong class="summary-value">{formatNumber(stats.totalStitches)}</strong>
        </article>
        <article class="summary-card summary-today">
          <span class="summary-label">{t('Heute markiert')}</span>
          <strong class="summary-value">{formatNumber(stats.todayMarked)}</strong>
          <span class="summary-detail">{todayDetails()}</span>
        </article>
      </div>
    </section>

    <section class="statistics-panel" aria-labelledby="statistics-daily-heading">
      <h2 id="statistics-daily-heading">{t('Markierte Stiche pro Tag')}</h2>
      <p class="statistics-hint">
        {t('Die letzten 14 Tage und alle erfassten Tageswerte.')}
      </p>
      <div
        class="daily-chart"
        role="img"
        aria-label={t('Fortschritt der letzten {count} Tage', { count: RECENT_DAY_COUNT })}
      >
        {#each stats.recentDays as day (day.date)}
          <div
            class={`daily-column${day.date === stats.today ? ' today' : ''}`}
            data-date={day.date}
            title={dayLabel(day)}
          >
            <span class="daily-bar-value">{day.marked > 0 ? formatNumber(day.marked) : ''}</span>
            <div class="daily-bar-track">
              <div
                class={`daily-bar${day.marked === 0 ? ' empty' : ''}${
                  day.unmarked > 0 ? ' has-removals' : ''
                }`}
                style={`height: ${barPercent(day)}%`}
              ></div>
            </div>
            <span class="daily-date">{formatShortDate(day.date)}</span>
          </div>
        {/each}
      </div>
      {#if stats.activityDays.length === 0}
        <p class="statistics-empty">{t('Noch keine Tageswerte erfasst.')}</p>
      {:else}
        <ul class="daily-list" aria-label={t('Erfasste Tageswerte')}>
          {#each stats.activityDays as day (day.date)}
            <li class="daily-list-item" data-date={day.date}>
              <span class="daily-list-date">{formatDate(day.date)}</span>
              <span class="daily-list-counts">
                {#if day.marked > 0}
                  <span class="daily-list-marked">
                    {t('{count} markiert', { count: formatNumber(day.marked) })}
                  </span>
                {/if}
                {#if day.unmarked > 0}
                  <span class="daily-list-unmarked">
                    {t('{count} entfernt', { count: formatNumber(day.unmarked) })}
                  </span>
                {/if}
              </span>
            </li>
          {/each}
        </ul>
      {/if}
    </section>

    <div class="statistics-grid">
      <section class="statistics-panel" aria-labelledby="statistics-metrics-heading">
        <h2 id="statistics-metrics-heading">{t('Weitere Kennzahlen')}</h2>
        <dl class="metric-grid">
          <div class="metric-item">
            <dt>{t('Aktive Tage')}</dt>
            <dd>{formatNumber(stats.activeDays)}</dd>
          </div>
          <div class="metric-item">
            <dt>{t('Ø pro aktivem Tag')}</dt>
            <dd>{formatDecimal(stats.averageMarkedPerActiveDay)}</dd>
          </div>
          <div class="metric-item">
            <dt>{t('Aktuelle Serie')}</dt>
            <dd>{formatDays(stats.currentStreak)}</dd>
            <span class="metric-sub">
              {t('Längste Serie: {value}', { value: formatDays(stats.longestStreak) })}
            </span>
          </div>
          {#if stats.bestDay}
            <div class="metric-item">
              <dt>{t('Bester Tag')}</dt>
              <dd>{formatNumber(stats.bestDay.marked)}</dd>
              <span class="metric-sub">{formatDate(stats.bestDay.date)}</span>
            </div>
          {/if}
        </dl>
        <p class="statistics-projection">{projectionText}</p>
      </section>

      {#if stats.chartProgress.length > 1}
        <section class="statistics-panel" aria-labelledby="statistics-charts-heading">
          <h2 id="statistics-charts-heading">{t('Fortschritt pro Stickvorlage')}</h2>
          <ul class="chart-progress-list">
            {#each stats.chartProgress as entry (entry.imageId)}
              <li class="chart-progress-item">
                <div class="chart-progress-header">
                  <span class="chart-progress-name">{entry.fileName}</span>
                  <span class="chart-progress-count">
                    {t('{marked} von {total} Stichen', {
                      marked: formatNumber(entry.markedStitches),
                      total: formatNumber(entry.totalStitches),
                    })} · {formatPercent(entry.completionPercent)}
                  </span>
                </div>
                <div
                  class="progress-track progress-track-small"
                  role="progressbar"
                  aria-label={t('Fortschritt für {name}', { name: entry.fileName })}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(entry.completionPercent)}
                >
                  <div
                    class="progress-fill"
                    style={`width: ${Math.min(100, Math.max(0, entry.completionPercent))}%`}
                  ></div>
                </div>
              </li>
            {/each}
          </ul>
        </section>
      {/if}
    </div>
  </div>
{/if}

<style>
  .statistics-step {
    display: grid;
    gap: 1rem;
  }

  .statistics-panel {
    display: grid;
    gap: 0.25rem;
    padding: 1rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface);
    box-shadow: var(--shadow-sm);
  }

  .statistics-panel h2 {
    margin: 0;
    font-size: 1.05rem;
  }

  .panel-header {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
  }

  .progress-percent {
    color: var(--color-accent);
    font-size: 1.35rem;
    font-variant-numeric: tabular-nums;
  }

  .statistics-hint {
    margin: 0.3rem 0 0.75rem;
    color: var(--color-text-muted);
    font-size: 0.85rem;
  }

  .statistics-empty {
    margin: 0.5rem 0 0;
    color: var(--color-text-muted);
  }

  .progress-track {
    height: 0.75rem;
    overflow: hidden;
    border-radius: 999px;
    background: var(--color-surface-muted);
  }

  .progress-track-small {
    height: 0.45rem;
  }

  .progress-fill {
    height: 100%;
    border-radius: inherit;
    background: var(--color-accent);
    transition: width 180ms ease;
  }

  .summary-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(9.5rem, 1fr));
    gap: 0.75rem;
    margin-top: 0.65rem;
  }

  .summary-card {
    display: grid;
    gap: 0.15rem;
    padding: 0.75rem 0.85rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-bg);
  }

  .summary-marked {
    border-color: color-mix(in srgb, var(--color-accent) 55%, var(--color-border));
  }

  .summary-label {
    color: var(--color-text-muted);
    font-size: 0.8rem;
  }

  .summary-value {
    font-size: clamp(1.35rem, 2.4vw, 1.8rem);
    font-variant-numeric: tabular-nums;
    line-height: 1.15;
  }

  .summary-detail {
    color: var(--color-text-muted);
    font-size: 0.76rem;
  }

  .daily-chart {
    display: grid;
    grid-template-columns: repeat(14, minmax(1.35rem, 1fr));
    gap: 0.3rem;
    align-items: end;
    padding: 0.75rem 0.4rem 0.4rem;
    overflow-x: auto;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-bg);
  }

  .daily-column {
    display: grid;
    grid-template-rows: 1rem 7rem auto;
    gap: 0.2rem;
    justify-items: center;
    min-width: 0;
  }

  .daily-bar-value {
    color: var(--color-text-muted);
    font-size: 0.7rem;
    font-variant-numeric: tabular-nums;
    line-height: 1rem;
  }

  .daily-bar-track {
    display: flex;
    align-items: flex-end;
    width: 100%;
    height: 7rem;
  }

  .daily-bar {
    width: 100%;
    min-height: 2px;
    border-radius: 0.25rem 0.25rem 0 0;
    background: var(--color-accent);
  }

  .daily-bar.empty {
    min-height: 0;
  }

  .daily-bar.has-removals {
    background-image: repeating-linear-gradient(
      -45deg,
      rgb(255 255 255 / 30%) 0 3px,
      transparent 3px 6px
    );
  }

  .daily-date {
    color: var(--color-text-muted);
    font-size: 0.68rem;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .daily-column.today .daily-date {
    color: var(--color-text);
    font-weight: 700;
  }

  .daily-list {
    display: grid;
    gap: 0.3rem;
    max-height: 14rem;
    margin: 0.75rem 0 0;
    padding: 0;
    overflow-y: auto;
    list-style: none;
  }

  .daily-list-item {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 0.5rem;
    padding: 0.4rem 0.55rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-bg);
    font-size: 0.85rem;
  }

  .daily-list-date {
    font-weight: 600;
  }

  .daily-list-counts {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.45rem;
    color: var(--color-text-muted);
    font-variant-numeric: tabular-nums;
  }

  .daily-list-marked {
    color: var(--color-accent);
    font-weight: 600;
  }

  .daily-list-unmarked {
    color: var(--color-danger);
  }

  .statistics-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(19rem, 1fr));
    gap: 1rem;
    align-items: start;
  }

  .metric-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr));
    gap: 0.65rem;
    margin: 0.75rem 0 0;
  }

  .metric-item {
    display: grid;
    gap: 0.15rem;
    align-content: start;
    padding: 0.65rem 0.75rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-bg);
  }

  .metric-item dt {
    color: var(--color-text-muted);
    font-size: 0.78rem;
  }

  .metric-item dd {
    margin: 0;
    font-size: 1.15rem;
    font-variant-numeric: tabular-nums;
    font-weight: 700;
  }

  .metric-sub {
    color: var(--color-text-muted);
    font-size: 0.75rem;
  }

  .statistics-projection {
    margin: 0.8rem 0 0;
    color: var(--color-text-muted);
    font-size: 0.85rem;
  }

  .chart-progress-list {
    display: grid;
    gap: 0.65rem;
    margin: 0.75rem 0 0;
    padding: 0;
    list-style: none;
  }

  .chart-progress-item {
    display: grid;
    gap: 0.3rem;
  }

  .chart-progress-header {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 0.4rem;
    font-size: 0.85rem;
  }

  .chart-progress-name {
    min-width: 0;
    overflow-wrap: anywhere;
    font-weight: 600;
  }

  .chart-progress-count {
    color: var(--color-text-muted);
    font-variant-numeric: tabular-nums;
  }
</style>
