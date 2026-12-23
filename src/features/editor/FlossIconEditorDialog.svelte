<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import {
    getFlossBrandLabel,
    getFlossIconText,
    getFlossNumberLabel,
    getStitchTypeLabel,
    type Floss,
  } from '../../domain/project/model';
  import {
    extractStitchSymbolFeature,
    findSimilarStitchSymbols,
    findSimilarStitchSymbolsToFeature,
    type StitchSymbolSuggestion,
  } from '../../lib/image/stitch-symbol-matching';
  import {
    getStitchSymbolById,
    STITCH_SYMBOLS,
    type StitchSymbol,
  } from '../../lib/symbols/stitch-symbols';
  import { t } from '../../lib/i18n.svelte';
  import Icon from '../../ui/Icon.svelte';
  import StitchSymbolSvg from '../../ui/StitchSymbolSvg.svelte';

  interface Props {
    floss: Floss;
    onSelectSymbol: (symbolId: string) => void;
    onUseExtracted: () => void;
    onClose: () => void;
  }

  let { floss, onSelectSymbol, onUseExtracted, onClose }: Props = $props();

  let dialog: HTMLDialogElement | undefined = $state();
  let selectedSymbolId = $state<string | null>(untrack(() => floss.symbolId ?? null));
  let searchQuery = $state('');
  let suggestions = $state<StitchSymbolSuggestion[]>([]);
  let suggestionsLoading = $state(false);
  let suggestionsError = $state<string | null>(null);

  const flossLabel = $derived(
    [getStitchTypeLabel(floss.stitchType), getFlossBrandLabel(floss.brand), getFlossNumberLabel(floss)]
      .filter((part) => part.length > 0)
      .join(' · '),
  );
  const selectedSymbol = $derived(getStitchSymbolById(selectedSymbolId ?? undefined));
  const filteredGroups = $derived.by(() => {
    const query = searchQuery.trim().toLowerCase();
    const groups = new Map<string, StitchSymbol[]>();
    for (const symbol of STITCH_SYMBOLS) {
      if (
        query.length > 0 &&
        !symbol.name.toLowerCase().includes(query) &&
        symbol.character !== query
      ) {
        continue;
      }
      const existing = groups.get(symbol.category);
      if (existing) existing.push(symbol);
      else groups.set(symbol.category, [symbol]);
    }
    return [...groups.entries()].map(([category, symbols]) => ({ category, symbols }));
  });

  onMount(() => {
    dialog?.showModal();
  });

  $effect(() => {
    const extractedIcon = floss.symbolIcon;
    const currentSymbolId = floss.symbolId;
    if (!extractedIcon && !currentSymbolId) {
      suggestions = [];
      suggestionsLoading = false;
      suggestionsError = null;
      return;
    }

    let cancelled = false;
    suggestionsLoading = true;
    suggestionsError = null;
    const request = extractedIcon
      ? findSimilarStitchSymbols(extractedIcon, 5)
      : Promise.resolve(
          findSimilarStitchSymbolsToFeature(
            extractStitchSymbolFeature(currentSymbolId ?? ''),
            5,
            currentSymbolId,
          ),
        );
    request
      .then((result) => {
        if (cancelled) return;
        suggestions = result;
        suggestionsLoading = false;
      })
      .catch((error) => {
        console.error('Failed to compare stitch symbols', error);
        if (cancelled) return;
        suggestions = [];
        suggestionsError = t('Vorschläge konnten nicht berechnet werden.');
        suggestionsLoading = false;
      });
    return () => {
      cancelled = true;
    };
  });

  function symbolAriaLabel(symbol: StitchSymbol): string {
    return symbol.character ? `${symbol.name} (${symbol.character})` : symbol.name;
  }

  function selectSymbol(symbolId: string): void {
    selectedSymbolId = symbolId;
  }

  function closeDialog(): void {
    onClose();
  }

  function handleApply(): void {
    if (!selectedSymbolId) return;
    onSelectSymbol(selectedSymbolId);
  }

  function handleUseExtracted(): void {
    onUseExtracted();
  }
</script>

<dialog
  bind:this={dialog}
  class="icon-editor-dialog"
  aria-labelledby="icon-editor-heading"
  onclose={onClose}
>
  <div class="dialog-header">
    <div>
      <h2 id="icon-editor-heading">{t('Icon bearbeiten')}</h2>
      <p class="dialog-subtitle">{flossLabel}</p>
    </div>
    <button
      class="button button-ghost icon-button"
      type="button"
      onclick={closeDialog}
      aria-label={t('Icon-Bearbeitung schließen')}
      title={t('Schließen')}
    >
      <Icon name="close" />
    </button>
  </div>

  <div class="dialog-body">
    <section class="preview-panel" aria-label={t('Icon-Vorschau')}>
      <div class="icon-preview-frame" aria-hidden="true">
        {#if selectedSymbolId}
          <StitchSymbolSvg symbolId={selectedSymbolId} class="icon-preview-vector" />
        {:else if floss.symbolIcon}
          <img
            class="icon-preview-image"
            src={floss.symbolIcon}
            alt={t('Extrahiertes Symbol-Icon')}
          />
        {:else}
          <span class="icon-preview-text">{getFlossIconText(floss)}</span>
        {/if}
      </div>
      <div class="preview-info">
        <h3>{t('Vorschau')}</h3>
        {#if selectedSymbol}
          <p class="preview-selection">
            {t('Symbol')} <strong>{selectedSymbol.name}</strong>
            {#if selectedSymbol.character}
              <span class="preview-symbol-ref">{selectedSymbol.character}</span>
            {/if}
          </p>
        {:else if floss.symbolIcon}
          <p class="preview-selection">{t('Extrahiertes Icon')}</p>
        {:else}
          <p class="preview-selection">{t('Noch kein Icon vorhanden')}</p>
        {/if}
        {#if floss.symbolIcon}
          <div class="extracted-reference">
            <img src={floss.symbolIcon} alt="" aria-hidden="true" />
            <p>
              {t('Das extrahierte Icon bleibt intern für den Abgleich bei der Extraktion aus der Legende gespeichert und wird nur in der Anzeige ersetzt.')}
            </p>
          </div>
        {:else}
          <p class="hint">
            {t('Für dieses Garn ist noch kein extrahiertes Icon gespeichert. Die Vorschläge orientieren sich daher am aktuell gewählten Symbol.')}
          </p>
        {/if}
      </div>
    </section>

    <section class="suggestions-panel" aria-labelledby="symbol-suggestions-heading">
      <div class="section-header">
        <div>
          <h3 id="symbol-suggestions-heading">
            {t('Ähnliche Symbol-Vorschläge')}
            <span class="section-count">
              {suggestionsLoading ? 5 : suggestions.length}
            </span>
          </h3>
          <p class="section-hint">
            {t('Abgleich mit dem extrahierten Symbol aus der mitgelieferten Vektor-Symbolbibliothek (unabhängig von Systemschriften); die ähnlichsten Symbole werden zuerst vorgeschlagen.')}
          </p>
        </div>
      </div>

      {#if suggestionsLoading}
        <p class="status-text" role="status">{t('Vorschläge werden berechnet …')}</p>
      {:else if suggestionsError}
        <p class="error" role="alert">{suggestionsError}</p>
      {:else if !floss.symbolIcon && !floss.symbolId}
        <p class="empty-state">
          {t('Kein extrahiertes Icon für den Abgleich vorhanden – wähle ein Symbol aus der Übersicht.')}
        </p>
      {:else if suggestions.length === 0}
        <p class="empty-state">{t('Keine ähnlichen Symbole gefunden.')}</p>
      {:else}
        <div class="suggestion-grid">
          {#each suggestions as suggestion (suggestion.symbol.id)}
            <button
              class={selectedSymbolId === suggestion.symbol.id
                ? 'suggestion-card selected'
                : 'suggestion-card'}
              type="button"
              aria-pressed={selectedSymbolId === suggestion.symbol.id}
              onclick={() => selectSymbol(suggestion.symbol.id)}
              title={`${suggestion.symbol.name} – ${Math.round(suggestion.similarity * 100)} %`}
            >
              <StitchSymbolSvg symbolId={suggestion.symbol.id} class="suggestion-glyph" />
              <span class="suggestion-name">{suggestion.symbol.name}</span>
              <span class="suggestion-score">
                {Math.round(suggestion.similarity * 100)} %
              </span>
            </button>
          {/each}
        </div>
      {/if}
    </section>

    <section class="overview-panel" aria-labelledby="symbol-overview-heading">
      <div class="overview-header">
        <div>
          <h3 id="symbol-overview-heading">
            {t('Symbol-Übersicht')}
            <span class="section-count">{STITCH_SYMBOLS.length}</span>
          </h3>
          <p class="section-hint">
            {t('Häufige Symbole für Kreuzstich-Vorlagen, gruppiert nach Kategorien.')}
          </p>
        </div>
        <label class="field-label search-field">
          {t('Suche')}
          <input
            class="input"
            type="search"
            placeholder={t('Name oder Zeichen …')}
            bind:value={searchQuery}
          />
        </label>
      </div>

      <div class="overview-scroll">
        {#if filteredGroups.length === 0}
          <p class="empty-state">{t('Keine Symbole gefunden.')}</p>
        {:else}
          {#each filteredGroups as group (group.category)}
            <section class="overview-group">
              <h4>
                {t(group.category)}
                <span class="section-count">{group.symbols.length}</span>
              </h4>
              <div class="symbol-grid">
                {#each group.symbols as symbol (symbol.id)}
                  <button
                    class={selectedSymbolId === symbol.id ? 'symbol-tile selected' : 'symbol-tile'}
                    type="button"
                    aria-pressed={selectedSymbolId === symbol.id}
                    aria-label={symbolAriaLabel(symbol)}
                    title={`${symbol.name}${symbol.character ? ` – ${symbol.character}` : ''}`}
                    onclick={() => selectSymbol(symbol.id)}
                  >
                    <StitchSymbolSvg symbolId={symbol.id} class="symbol-glyph" />
                    <span class="symbol-name">{symbol.name}</span>
                  </button>
                {/each}
              </div>
            </section>
          {/each}
        {/if}
      </div>
    </section>
  </div>

  <div class="dialog-footer">
    <button
      class="button button-small"
      type="button"
      onclick={handleUseExtracted}
      disabled={!floss.symbolIcon && !floss.symbolId}
      title={
        floss.symbolIcon
          ? t('Das extrahierte Symbol-Icon wieder anzeigen')
          : t('Das Symbol entfernen')
      }
    >
      {floss.symbolIcon ? t('Extrahiertes Icon verwenden') : t('Symbol entfernen')}
    </button>
    <span class="footer-spacer"></span>
    <button class="button button-small" type="button" onclick={closeDialog}>{t('Abbrechen')}</button>
    <button
      class="button button-primary button-small"
      type="button"
      onclick={handleApply}
      disabled={!selectedSymbolId}
    >
      <Icon name="check" />
      {t('Übernehmen')}
    </button>
  </div>
</dialog>

<style>
  .icon-editor-dialog {
    width: min(96vw, 62rem);
    max-height: min(92vh, 52rem);
    padding: 0;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface);
    box-shadow: 0 22px 60px rgb(0 0 0 / 40%);
    color: var(--color-text);
  }

  .icon-editor-dialog[open] {
    display: grid;
    grid-template-rows: auto minmax(0, 1fr) auto;
  }

  .icon-editor-dialog::backdrop {
    background: rgb(20 20 20 / 52%);
  }

  .dialog-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 0.95rem 1.1rem 0.8rem;
    border-bottom: 1px solid var(--color-border);
  }

  .dialog-header h2 {
    margin: 0;
    font-size: 1.15rem;
  }

  .dialog-subtitle {
    margin: 0.2rem 0 0;
    color: var(--color-text-muted);
    font-size: 0.88rem;
  }

  .dialog-body {
    display: grid;
    align-content: start;
    gap: 1rem;
    padding: 1rem 1.1rem;
    overflow: auto;
  }

  .preview-panel,
  .suggestions-panel,
  .overview-panel {
    display: grid;
    gap: 0.7rem;
    padding: 0.9rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-bg);
  }

  .preview-panel {
    grid-template-columns: auto minmax(0, 1fr);
    align-items: center;
    gap: 0.9rem;
  }

  .preview-panel h3,
  .suggestions-panel h3,
  .overview-panel h3 {
    margin: 0;
    font-size: 1rem;
  }

  .icon-preview-frame {
    display: grid;
    width: 6.5rem;
    height: 6.5rem;
    place-items: center;
    overflow: hidden;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: #ffffff;
    color: #1b1b1b;
  }

  .icon-preview-frame :global(.icon-preview-vector) {
    width: 5rem;
    height: 5rem;
    color: #1b1b1b;
  }

  .preview-symbol-ref {
    margin-left: 0.35rem;
    color: var(--color-text-muted);
    font-size: 0.82rem;
  }

  .icon-preview-image {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: contain;
  }

  .icon-preview-text {
    color: var(--color-accent);
    font-size: 1.35rem;
    font-weight: 700;
  }

  .preview-info {
    display: grid;
    gap: 0.45rem;
    min-width: 0;
  }

  .preview-selection {
    margin: 0;
    color: var(--color-text);
    font-size: 0.92rem;
  }

  .extracted-reference {
    display: flex;
    align-items: center;
    gap: 0.55rem;
    color: var(--color-text-muted);
    font-size: 0.82rem;
  }

  .extracted-reference img {
    width: 2.4rem;
    height: 2.4rem;
    flex: 0 0 auto;
    border: 1px solid var(--color-border);
    border-radius: 0.3rem;
    background: #ffffff;
    object-fit: contain;
  }

  .extracted-reference p,
  .hint {
    margin: 0;
  }

  .hint {
    color: var(--color-text-muted);
    font-size: 0.82rem;
  }

  .section-header,
  .overview-header {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.6rem;
  }

  .section-header h3,
  .overview-header h3 {
    display: flex;
    align-items: center;
    gap: 0.4rem;
  }

  .section-hint,
  .empty-state,
  .status-text {
    margin: 0.2rem 0 0;
    color: var(--color-text-muted);
    font-size: 0.84rem;
  }

  .section-count {
    display: inline-grid;
    min-width: 1.4rem;
    height: 1.4rem;
    place-content: center;
    padding: 0 0.3rem;
    border-radius: 999px;
    background: var(--color-surface-muted);
    color: var(--color-text-muted);
    font-size: 0.78rem;
    font-weight: 700;
  }

  .search-field {
    flex: 0 1 15rem;
    min-width: 10rem;
  }

  .suggestion-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(8.5rem, 1fr));
    gap: 0.5rem;
  }

  .suggestion-card {
    display: grid;
    justify-items: center;
    gap: 0.2rem;
    padding: 0.55rem 0.45rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-surface);
    color: var(--color-text);
    text-align: center;
  }

  .suggestion-card:hover {
    background: var(--color-surface-muted);
  }

  .suggestion-card.selected {
    border-color: var(--color-accent);
    box-shadow: 0 0 0 2px var(--color-accent);
  }

  .suggestion-grid :global(.suggestion-glyph) {
    width: 2.4rem;
    height: 2.4rem;
  }

  .suggestion-name {
    font-size: 0.8rem;
    font-weight: 600;
    line-height: 1.25;
  }

  .suggestion-score {
    color: var(--color-text-muted);
    font-size: 0.76rem;
  }

  .overview-scroll {
    display: grid;
    gap: 0.85rem;
    max-height: 19rem;
    padding-right: 0.3rem;
    overflow-y: auto;
    overscroll-behavior: contain;
  }

  .overview-group {
    display: grid;
    gap: 0.4rem;
  }

  .overview-group h4 {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    margin: 0;
    color: var(--color-text);
    font-size: 0.88rem;
  }

  .symbol-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(5.4rem, 1fr));
    gap: 0.4rem;
  }

  .symbol-tile {
    display: grid;
    justify-items: center;
    align-content: start;
    gap: 0.2rem;
    min-height: 4.7rem;
    padding: 0.4rem 0.25rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-surface);
    color: var(--color-text);
    text-align: center;
  }

  .symbol-tile:hover {
    background: var(--color-surface-muted);
  }

  .symbol-tile.selected {
    border-color: var(--color-accent);
    box-shadow: 0 0 0 2px var(--color-accent);
    background: var(--color-surface-muted);
  }

  .symbol-tile :global(.symbol-glyph) {
    width: 2rem;
    height: 2rem;
  }

  .symbol-name {
    display: -webkit-box;
    overflow: hidden;
    color: var(--color-text-muted);
    font-size: 0.68rem;
    line-height: 1.15;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
  }

  .dialog-footer {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    padding: 0.7rem 1.1rem 0.85rem;
    border-top: 1px solid var(--color-border);
  }

  .footer-spacer {
    flex: 1 1 auto;
  }

  @media (max-width: 640px) {
    .preview-panel {
      grid-template-columns: 1fr;
    }
  }
</style>
