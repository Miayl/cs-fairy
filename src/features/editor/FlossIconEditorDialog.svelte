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
    extractUnicodeGlyphFeature,
    findSimilarUnicodeSymbols,
    findSimilarUnicodeSymbolsToFeature,
    type UnicodeSymbolSuggestion,
  } from '../../lib/image/unicode-symbol-matching';
  import {
    formatUnicodeSymbol,
    getUnicodeSymbolName,
    UNICODE_SYMBOLS,
    type UnicodeSymbol,
  } from '../../lib/image/unicode-symbols';
  import Icon from '../../ui/Icon.svelte';

  interface Props {
    floss: Floss;
    onSelectSymbol: (symbol: string) => void;
    onUseExtracted: () => void;
    onClose: () => void;
  }

  let { floss, onSelectSymbol, onUseExtracted, onClose }: Props = $props();

  let dialog: HTMLDialogElement | undefined = $state();
  let selectedSymbol = $state<string | null>(untrack(() => floss.unicodeSymbol ?? null));
  let searchQuery = $state('');
  let suggestions = $state<UnicodeSymbolSuggestion[]>([]);
  let suggestionsLoading = $state(false);
  let suggestionsError = $state<string | null>(null);

  const flossLabel = $derived(
    [getStitchTypeLabel(floss.stitchType), getFlossBrandLabel(floss.brand), getFlossNumberLabel(floss)]
      .filter((part) => part.length > 0)
      .join(' · '),
  );
  const selectedSymbolName = $derived(
    selectedSymbol ? getUnicodeSymbolName(selectedSymbol) : undefined,
  );
  const filteredGroups = $derived.by(() => {
    const query = searchQuery.trim().toLowerCase();
    const groups = new Map<string, UnicodeSymbol[]>();
    for (const symbol of UNICODE_SYMBOLS) {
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
    const currentUnicode = floss.unicodeSymbol;
    if (!extractedIcon && !currentUnicode) {
      suggestions = [];
      suggestionsLoading = false;
      suggestionsError = null;
      return;
    }

    let cancelled = false;
    suggestionsLoading = true;
    suggestionsError = null;
    const request = extractedIcon
      ? findSimilarUnicodeSymbols(extractedIcon, 5)
      : Promise.resolve(
          findSimilarUnicodeSymbolsToFeature(
            extractUnicodeGlyphFeature(currentUnicode ?? ''),
            5,
            currentUnicode,
          ),
        );
    request
      .then((result) => {
        if (cancelled) return;
        suggestions = result;
        suggestionsLoading = false;
      })
      .catch((error) => {
        console.error('Failed to compare unicode symbols', error);
        if (cancelled) return;
        suggestions = [];
        suggestionsError = 'Vorschläge konnten nicht berechnet werden.';
        suggestionsLoading = false;
      });
    return () => {
      cancelled = true;
    };
  });

  function selectSymbol(character: string): void {
    selectedSymbol = character;
  }

  function closeDialog(): void {
    onClose();
  }

  function handleApply(): void {
    if (!selectedSymbol) return;
    onSelectSymbol(selectedSymbol);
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
      <h2 id="icon-editor-heading">Icon bearbeiten</h2>
      <p class="dialog-subtitle">{flossLabel}</p>
    </div>
    <button
      class="button button-ghost icon-button"
      type="button"
      onclick={closeDialog}
      aria-label="Icon-Bearbeitung schließen"
      title="Schließen"
    >
      <Icon name="close" />
    </button>
  </div>

  <div class="dialog-body">
    <section class="preview-panel" aria-label="Icon-Vorschau">
      <div class="icon-preview-frame" aria-hidden="true">
        {#if selectedSymbol}
          <span class="icon-preview-glyph">{formatUnicodeSymbol(selectedSymbol)}</span>
        {:else if floss.symbolIcon}
          <img
            class="icon-preview-image"
            src={floss.symbolIcon}
            alt="Extrahiertes Symbol-Icon"
          />
        {:else}
          <span class="icon-preview-text">{getFlossIconText(floss)}</span>
        {/if}
      </div>
      <div class="preview-info">
        <h3>Vorschau</h3>
        {#if selectedSymbol}
          <p class="preview-selection">
            Unicode-Zeichen <strong>{formatUnicodeSymbol(selectedSymbol)}</strong>
            {#if selectedSymbolName}· {selectedSymbolName}{/if}
          </p>
        {:else if floss.symbolIcon}
          <p class="preview-selection">Extrahiertes Icon</p>
        {:else}
          <p class="preview-selection">Noch kein Icon vorhanden</p>
        {/if}
        {#if floss.symbolIcon}
          <div class="extracted-reference">
            <img src={floss.symbolIcon} alt="" aria-hidden="true" />
            <p>
              Das extrahierte Icon bleibt intern für den Abgleich bei der
              Fadenextraktion gespeichert und wird nur in der Anzeige ersetzt.
            </p>
          </div>
        {:else}
          <p class="hint">
            Für diesen Faden ist noch kein extrahiertes Icon gespeichert. Die Vorschläge
            orientieren sich daher am aktuell gewählten Unicode-Zeichen.
          </p>
        {/if}
      </div>
    </section>

    <section class="suggestions-panel" aria-labelledby="unicode-suggestions-heading">
      <div class="section-header">
        <div>
          <h3 id="unicode-suggestions-heading">
            Ähnliche Unicode-Vorschläge
            <span class="section-count">
              {suggestionsLoading ? 5 : suggestions.length}
            </span>
          </h3>
          <p class="section-hint">
            Abgleich mit dem extrahierten Symbol; die ähnlichsten Zeichen werden zuerst
            vorgeschlagen.
          </p>
        </div>
      </div>

      {#if suggestionsLoading}
        <p class="status-text" role="status">Vorschläge werden berechnet …</p>
      {:else if suggestionsError}
        <p class="error" role="alert">{suggestionsError}</p>
      {:else if !floss.symbolIcon && !floss.unicodeSymbol}
        <p class="empty-state">
          Kein extrahiertes Icon für den Abgleich vorhanden – wähle ein Zeichen aus der
          Übersicht.
        </p>
      {:else if suggestions.length === 0}
        <p class="empty-state">Keine ähnlichen Unicode-Zeichen gefunden.</p>
      {:else}
        <div class="suggestion-grid">
          {#each suggestions as suggestion (suggestion.symbol.character)}
            <button
              class={selectedSymbol === suggestion.symbol.character
                ? 'suggestion-card selected'
                : 'suggestion-card'}
              type="button"
              aria-pressed={selectedSymbol === suggestion.symbol.character}
              onclick={() => selectSymbol(suggestion.symbol.character)}
              title={`${suggestion.symbol.name} – ${Math.round(suggestion.similarity * 100)} %`}
            >
              <span class="suggestion-glyph" aria-hidden="true">
                {formatUnicodeSymbol(suggestion.symbol.character)}
              </span>
              <span class="suggestion-name">{suggestion.symbol.name}</span>
              <span class="suggestion-score">
                {Math.round(suggestion.similarity * 100)} %
              </span>
            </button>
          {/each}
        </div>
      {/if}
    </section>

    <section class="overview-panel" aria-labelledby="unicode-overview-heading">
      <div class="overview-header">
        <div>
          <h3 id="unicode-overview-heading">
            Unicode-Übersicht
            <span class="section-count">{UNICODE_SYMBOLS.length}</span>
          </h3>
          <p class="section-hint">
            Häufige Symbole für Kreuzstich-Vorlagen, gruppiert nach Kategorien.
          </p>
        </div>
        <label class="field-label search-field">
          Suche
          <input
            class="input"
            type="search"
            placeholder="Name oder Zeichen …"
            bind:value={searchQuery}
          />
        </label>
      </div>

      <div class="overview-scroll">
        {#if filteredGroups.length === 0}
          <p class="empty-state">Keine Unicode-Zeichen gefunden.</p>
        {:else}
          {#each filteredGroups as group (group.category)}
            <section class="overview-group">
              <h4>
                {group.category}
                <span class="section-count">{group.symbols.length}</span>
              </h4>
              <div class="unicode-grid">
                {#each group.symbols as symbol (symbol.character)}
                  <button
                    class={selectedSymbol === symbol.character
                      ? 'unicode-tile selected'
                      : 'unicode-tile'}
                    type="button"
                    aria-pressed={selectedSymbol === symbol.character}
                    aria-label={`${symbol.name} (${symbol.character})`}
                    title={`${symbol.name} – ${symbol.character}`}
                    onclick={() => selectSymbol(symbol.character)}
                  >
                    <span class="unicode-glyph" aria-hidden="true">
                      {formatUnicodeSymbol(symbol.character)}
                    </span>
                    <span class="unicode-name">{symbol.name}</span>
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
      disabled={!floss.symbolIcon && !floss.unicodeSymbol}
      title={
        floss.symbolIcon
          ? 'Das extrahierte Symbol-Icon wieder anzeigen'
          : 'Das Unicode-Zeichen entfernen'
      }
    >
      {floss.symbolIcon ? 'Extrahiertes Icon verwenden' : 'Unicode-Zeichen entfernen'}
    </button>
    <span class="footer-spacer"></span>
    <button class="button button-small" type="button" onclick={closeDialog}>Abbrechen</button>
    <button
      class="button button-primary button-small"
      type="button"
      onclick={handleApply}
      disabled={!selectedSymbol}
    >
      <Icon name="check" />
      Übernehmen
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

  .icon-preview-glyph {
    font-family:
      'Segoe UI Symbol', 'Noto Sans Symbols 2', 'Noto Sans Symbols', 'DejaVu Sans', sans-serif;
    font-size: 4rem;
    font-variant-emoji: text;
    line-height: 1;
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

  .suggestion-glyph {
    font-family:
      'Segoe UI Symbol', 'Noto Sans Symbols 2', 'Noto Sans Symbols', 'DejaVu Sans', sans-serif;
    font-size: 2.2rem;
    font-variant-emoji: text;
    line-height: 1.1;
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

  .unicode-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(5.4rem, 1fr));
    gap: 0.4rem;
  }

  .unicode-tile {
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

  .unicode-tile:hover {
    background: var(--color-surface-muted);
  }

  .unicode-tile.selected {
    border-color: var(--color-accent);
    box-shadow: 0 0 0 2px var(--color-accent);
    background: var(--color-surface-muted);
  }

  .unicode-glyph {
    font-family:
      'Segoe UI Symbol', 'Noto Sans Symbols 2', 'Noto Sans Symbols', 'DejaVu Sans', sans-serif;
    font-size: 1.7rem;
    font-variant-emoji: text;
    line-height: 1.1;
  }

  .unicode-name {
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
