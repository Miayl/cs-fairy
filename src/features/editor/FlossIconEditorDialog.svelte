<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import {
    normalizeFlossColor,
    getFlossBrandLabel,
    getFlossIconText,
    getFlossNumberLabel,
    getStitchTypeLabel,
    type Floss,
  } from '../../domain/project/model';
  import {
    DEFAULT_FLOSS_COLOR,
    FLOSS_COLOR_PRESETS,
  } from '../../domain/project/floss-icon-colors';
  import {
    extractStitchSymbolFeature,
    findSimilarStitchSymbols,
    findSimilarStitchSymbolsToFeature,
    hasRecognizedSymbolSuggestion,
    type StitchSymbolSuggestion,
  } from '../../lib/image/stitch-symbol-matching';
  import {
    getStitchSymbolById,
    STITCH_SYMBOLS,
    type StitchSymbol,
  } from '../../lib/symbols/stitch-symbols';
  import { t } from '../../lib/i18n.svelte';
  import FlossColorSwatch from '../../ui/FlossColorSwatch.svelte';
  import Icon from '../../ui/Icon.svelte';
  import StitchSymbolSvg from '../../ui/StitchSymbolSvg.svelte';
  import { captureFocus, restoreFocus } from '../../ui/focus-return';
  import { createMediaQuery } from '../../ui/media-query.svelte.ts';

  interface Props {
    floss: Floss;
    onSelectSymbol: (symbolId: string) => void;
    onSelectColor: (color: string) => void;
    onUseExtracted: () => void;
    onClose: () => void;
  }

  let { floss, onSelectSymbol, onSelectColor, onUseExtracted, onClose }: Props = $props();

  let dialog: HTMLDialogElement | undefined = $state();
  let returnFocus: HTMLElement | null = null;
  let selectedSymbolId = $state<string | null>(untrack(() => floss.symbolId ?? null));
  let selectedColor = $state<string | null>(
    untrack(() => (floss.symbolId ? null : (floss.symbolColor ?? null))),
  );
  let colorPickerValue = $state(
    untrack(() => floss.symbolColor ?? DEFAULT_FLOSS_COLOR),
  );
  let colorHexValue = $state(untrack(() => floss.symbolColor ?? ''));
  let colorHexInvalid = $state(false);
  let searchQuery = $state('');
  let suggestions = $state<StitchSymbolSuggestion[]>([]);
  let suggestionsLoading = $state(false);
  let suggestionsError = $state<string | null>(null);

  const compactQuery = createMediaQuery('(max-width: 900px), (pointer: coarse)');
  const compact = $derived(compactQuery.current);
  type EditorTab = 'color' | 'symbols';
  const EDITOR_TABS: readonly EditorTab[] = ['color', 'symbols'];
  function initialEditorTab(): EditorTab {
    return floss.symbolIcon || floss.symbolId ? 'symbols' : 'color';
  }
  let activeTab = $state<EditorTab>(untrack(initialEditorTab));
  let tabTouched = $state(false);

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
      if (query.length > 0) {
        const translatedName = t(symbol.name).toLowerCase();
        const translatedCategory = t(symbol.category).toLowerCase();
        const matches =
          symbol.name.toLowerCase().includes(query) ||
          translatedName.includes(query) ||
          translatedCategory.includes(query) ||
          symbol.character === query;
        if (!matches) continue;
      }
      const existing = groups.get(symbol.category);
      if (existing) existing.push(symbol);
      else groups.set(symbol.category, [symbol]);
    }
    return [...groups.entries()].map(([category, symbols]) => ({ category, symbols }));
  });

  onMount(() => {
    returnFocus = captureFocus();
    dialog?.showModal();
    dialog?.focus({ preventScroll: true });
    return () => restoreFocus(returnFocus);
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
        if (
          compact &&
          !tabTouched &&
          floss.symbolIcon &&
          !floss.symbolId &&
          !hasRecognizedSymbolSuggestion(result)
        ) {
          activeTab = 'color';
        }
      })
      .catch((error) => {
        console.error('Failed to compare stitch symbols', error);
        if (cancelled) return;
        suggestions = [];
        suggestionsError = t('Vorschläge konnten nicht berechnet werden.');
        suggestionsLoading = false;
        if (compact && !tabTouched && floss.symbolIcon && !floss.symbolId) {
          activeTab = 'color';
        }
      });
    return () => {
      cancelled = true;
    };
  });

  function symbolAriaLabel(symbol: StitchSymbol): string {
    const name = t(symbol.name);
    return symbol.character ? `${name} (${symbol.character})` : name;
  }

  function selectSymbol(symbolId: string): void {
    selectedSymbolId = symbolId;
    selectedColor = null;
    colorHexInvalid = false;
  }

  function selectColor(color: string): void {
    const normalized = normalizeFlossColor(color);
    if (!normalized) return;
    selectedColor = normalized;
    selectedSymbolId = null;
    colorPickerValue = normalized;
    colorHexValue = normalized;
    colorHexInvalid = false;
  }

  function handleColorPickerInput(event: Event): void {
    selectColor((event.currentTarget as HTMLInputElement).value);
  }

  function handleHexInput(event: Event): void {
    const value = (event.currentTarget as HTMLInputElement).value;
    colorHexValue = value;
    const normalized = normalizeFlossColor(value);
    if (normalized) {
      selectedColor = normalized;
      selectedSymbolId = null;
      colorPickerValue = normalized;
      colorHexInvalid = false;
    } else {
      colorHexInvalid = value.trim().length > 0;
    }
  }

  function closeDialog(): void {
    if (dialog?.open) {
      dialog.close();
    } else {
      onClose();
    }
  }

  function handleApply(): void {
    if (selectedSymbolId) {
      onSelectSymbol(selectedSymbolId);
      return;
    }
    if (selectedColor && !colorHexInvalid) {
      onSelectColor(selectedColor);
    }
  }

  function handleUseExtracted(): void {
    onUseExtracted();
  }

  function selectTab(tab: EditorTab): void {
    tabTouched = true;
    activeTab = tab;
  }

  function handleTabKeydown(event: KeyboardEvent, current: EditorTab): void {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const index = EDITOR_TABS.indexOf(current);
    const offset = event.key === 'ArrowRight' ? 1 : -1;
    const next = EDITOR_TABS[(index + offset + EDITOR_TABS.length) % EDITOR_TABS.length];
    if (!next) return;
    selectTab(next);
    requestAnimationFrame(() => document.getElementById(`icon-tab-${next}`)?.focus());
  }
</script>

{#snippet previewPanel()}
    <section class="preview-panel" aria-label={t('Icon-Vorschau')}>
    <div class="icon-preview-frame" aria-hidden="true">
      {#if selectedSymbolId}
        <StitchSymbolSvg symbolId={selectedSymbolId} class="icon-preview-vector" />
      {:else if selectedColor}
        <FlossColorSwatch color={selectedColor} class="icon-preview-color" />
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
          {t('Symbol')} <strong>{t(selectedSymbol.name)}</strong>
          {#if selectedSymbol.character}
            <span class="preview-symbol-ref">{selectedSymbol.character}</span>
          {/if}
        </p>
      {:else if selectedColor}
        <p class="preview-selection">
          {t('Farbe')} <strong>{selectedColor}</strong>
        </p>
      {:else if floss.symbolIcon}
        <p class="preview-selection">{t('Extrahiertes Icon')}</p>
      {:else}
        <p class="preview-selection">{t('Noch kein Icon vorhanden')}</p>
      {/if}
      {#if floss.symbolIcon}
        <div class="extracted-reference">
          <img src={floss.symbolIcon} alt="" aria-hidden="true" />
          <span>{t('Extrahiertes Icon')}</span>
        </div>
      {:else}
        <p class="hint">
          {t('Für dieses Garn ist noch kein extrahiertes Icon gespeichert. Die Vorschläge orientieren sich daher am aktuell gewählten Symbol.')}
        </p>
      {/if}
    </div>
  </section>
{/snippet}

<dialog
  bind:this={dialog}
  class="icon-editor-dialog"
  aria-labelledby="icon-editor-heading"
  tabindex="-1"
  onclose={onClose}
>
  <div class="dialog-header">
    <div>
      <h2 id="icon-editor-heading">{t('Icon bearbeiten')}</h2>
      <p class="dialog-subtitle">{flossLabel}</p>
      <p class="editor-choice-hint" role="note">
        {t('Entweder Farbe oder Symbol – die Auswahl des einen entfernt das andere.')}
      </p>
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

  {#if compact}
    <div class="compact-preview-shell">
      {@render previewPanel()}
    </div>
    <div class="editor-tabs" role="tablist" aria-label={t('Bereiche der Icon-Bearbeitung')}>
      <button
        class={activeTab === 'color' ? 'editor-tab active' : 'editor-tab'}
        id="icon-tab-color"
        type="button"
        role="tab"
        aria-selected={activeTab === 'color'}
        aria-controls="icon-panel-color"
        tabindex={activeTab === 'color' ? 0 : -1}
        onclick={() => selectTab('color')}
        onkeydown={(event) => handleTabKeydown(event, 'color')}
      >
        {t('Farbe')}
      </button>
      <button
        class={activeTab === 'symbols' ? 'editor-tab active' : 'editor-tab'}
        id="icon-tab-symbols"
        type="button"
        role="tab"
        aria-selected={activeTab === 'symbols'}
        aria-controls="icon-panel-symbols"
        tabindex={activeTab === 'symbols' ? 0 : -1}
        onclick={() => selectTab('symbols')}
        onkeydown={(event) => handleTabKeydown(event, 'symbols')}
      >
        {t('Symbole')}
        <span class="editor-tab-count">{STITCH_SYMBOLS.length}</span>
      </button>
    </div>
  {/if}

  <div class="dialog-body">
    {#if !compact}
      {@render previewPanel()}
    {/if}

    {#if !compact || activeTab === 'color'}
      <section
        class="color-panel"
        id="icon-panel-color"
        role={compact ? 'tabpanel' : undefined}
        aria-labelledby={compact ? 'icon-color-heading' : 'icon-color-heading'}
      >
      <div class="section-header">
        <h3 id="icon-color-heading">{t('Farbe als Icon')}</h3>
        {#if selectedColor}
          <span class="selected-color-value">{selectedColor}</span>
        {/if}
      </div>
      <div class="color-preset-grid" role="group" aria-label={t('Farb-Presets')}>
        {#each FLOSS_COLOR_PRESETS as preset (preset.color)}
          <button
            class={selectedColor === preset.color ? 'color-preset selected' : 'color-preset'}
            type="button"
            aria-label={t('Farbe {name}', { name: t(preset.label) })}
            aria-pressed={selectedColor === preset.color}
            title={t(preset.label)}
            style={`--preset-color: ${preset.color}`}
            onclick={() => selectColor(preset.color)}
          >
            <span class="color-preset-fill"></span>
          </button>
        {/each}
      </div>
      <div class="free-color-row">
        <label class="field-label free-color-picker">
          {t('Freie Farbe')}
          <input
            class="color-picker-input"
            type="color"
            aria-label={t('Freie Farbe')}
            value={colorPickerValue}
            oninput={handleColorPickerInput}
          />
        </label>
        <label class="field-label hex-color-field">
          {t('Hex-Farbe')}
          <input
            class="input color-hex-input"
            type="text"
            aria-label={t('Hex-Farbe')}
            placeholder="#D32F2F"
            value={colorHexValue}
            spellcheck="false"
            autocomplete="off"
            oninput={handleHexInput}
          />
        </label>
        {#if colorHexInvalid}
          <span class="color-hex-error" role="alert">
            {t('Ungültiger Hex-Wert (z. B. #D32F2F)')}
          </span>
        {/if}
      </div>
      </section>
    {/if}

    {#if !compact || activeTab === 'symbols'}
      <div
        class="symbols-tab-panel"
        id="icon-panel-symbols"
        role={compact ? 'tabpanel' : undefined}
        aria-labelledby={compact ? 'icon-tab-symbols' : 'symbol-suggestions-heading'}
      >
      <section class="suggestions-panel" aria-labelledby="symbol-suggestions-heading">
      <div class="section-header">
        <div>
          <h3 id="symbol-suggestions-heading">
            {t('Ähnliche Symbol-Vorschläge')}
            <span class="section-count">
              {suggestionsLoading ? 5 : suggestions.length}
            </span>
          </h3>
        </div>
      </div>

      {#if suggestionsLoading}
        <p class="status-text" role="status" aria-live="polite">{t('Vorschläge werden berechnet …')}</p>
      {:else if suggestionsError}
        <p class="error" role="alert" aria-live="assertive">{suggestionsError}</p>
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
              title={`${t(suggestion.symbol.name)} – ${Math.round(suggestion.similarity * 100)} %`}
            >
              <StitchSymbolSvg symbolId={suggestion.symbol.id} class="suggestion-glyph" />
              <span class="suggestion-name">{t(suggestion.symbol.name)}</span>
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
                    title={`${t(symbol.name)}${symbol.character ? ` – ${symbol.character}` : ''}`}
                    onclick={() => selectSymbol(symbol.id)}
                  >
                    <StitchSymbolSvg symbolId={symbol.id} class="symbol-glyph" />
                    <span class="symbol-name">{t(symbol.name)}</span>
                  </button>
                {/each}
              </div>
            </section>
          {/each}
        {/if}
      </div>
      </section>
      </div>
    {/if}
  </div>

  <div class="dialog-footer">
    <button
      class="button button-small"
      type="button"
      onclick={handleUseExtracted}
      disabled={!floss.symbolIcon && !floss.symbolId && !floss.symbolColor}
      title={
        floss.symbolIcon
          ? t('Das extrahierte Symbol-Icon wieder anzeigen')
          : floss.symbolColor
            ? t('Farbe entfernen')
            : t('Das Symbol entfernen')
      }
    >
      {floss.symbolIcon
        ? t('Extrahiertes Icon verwenden')
        : floss.symbolColor
          ? t('Farbe entfernen')
          : t('Symbol entfernen')}
    </button>
    <span class="footer-spacer"></span>
    <button class="button button-small" type="button" onclick={closeDialog}>{t('Abbrechen')}</button>
    <button
      class="button button-primary button-small"
      type="button"
      onclick={handleApply}
      disabled={(!selectedSymbolId && !selectedColor) || (!!selectedColor && colorHexInvalid)}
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
    display: flex;
    flex-direction: column;
  }

  .icon-editor-dialog::backdrop {
    background: rgb(20 20 20 / 52%);
  }

  .dialog-header {
    display: flex;
    flex: 0 0 auto;
    align-items: flex-start;
    justify-content: space-between;
    gap: var(--space-3);
    padding: 0.95rem 1.1rem 0.8rem;
    border-bottom: 1px solid var(--color-border);
  }

  .dialog-header h2 {
    margin: 0;
    font-size: var(--font-size-lg);
  }

  .dialog-subtitle {
    margin: 0.2rem 0 0;
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
  }

  .editor-choice-hint {
    margin: 0.3rem 0 0;
    color: var(--color-text);
    font-size: var(--font-size-xs);
    font-weight: 600;
    line-height: 1.35;
  }

  .dialog-body {
    display: grid;
    flex: 1 1 auto;
    align-content: start;
    gap: var(--space-4);
    min-height: 0;
    padding: var(--space-4) 1.1rem;
    overflow: auto;
  }

  .compact-preview-shell {
    flex: 0 0 auto;
    padding: 0.55rem 1.1rem;
    border-bottom: 1px solid var(--color-border);
    background: var(--color-surface);
  }

  .compact-preview-shell .preview-panel {
    grid-template-columns: auto minmax(0, 1fr);
    align-items: center;
    gap: 0.7rem;
    padding: 0;
    border: 0;
    background: transparent;
  }

  .compact-preview-shell .icon-preview-frame {
    width: 4.25rem;
    height: 4.25rem;
  }

  .compact-preview-shell .icon-preview-frame :global(.icon-preview-vector),
  .compact-preview-shell .icon-preview-frame :global(.icon-preview-color) {
    width: 3.25rem;
    height: 3.25rem;
  }

  .compact-preview-shell .preview-info {
    gap: 0.2rem;
  }

  .compact-preview-shell .preview-info h3,
  .compact-preview-shell .preview-info .hint {
    display: none;
  }

  .compact-preview-shell .extracted-reference {
    gap: 0.4rem;
    font-size: var(--font-size-xs);
  }

  .compact-preview-shell .extracted-reference img {
    width: 2rem;
    height: 2rem;
  }

  .editor-tabs {
    display: flex;
    flex: 0 0 auto;
    gap: 0.35rem;
    padding: 0.45rem 1.1rem;
    overflow-x: auto;
    border-bottom: 1px solid var(--color-border);
    background: var(--color-surface);
  }

  .editor-tab {
    display: inline-flex;
    flex: 1 1 auto;
    align-items: center;
    justify-content: center;
    gap: 0.35rem;
    min-height: 2.5rem;
    padding: 0.35rem 0.6rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-bg);
    color: var(--color-text-muted);
    font: inherit;
    font-size: var(--font-size-sm);
    font-weight: 600;
    white-space: nowrap;
    cursor: pointer;
  }

  .editor-tab.active {
    border-color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 16%, var(--color-surface));
    color: var(--color-text);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--color-accent) 20%, transparent);
  }

  .editor-tab:focus-visible {
    outline: 2px solid var(--color-accent);
    outline-offset: 2px;
  }

  .editor-tab-count {
    display: inline-grid;
    min-width: 1.35rem;
    height: 1.35rem;
    place-content: center;
    padding: 0 0.3rem;
    border-radius: 999px;
    background: var(--color-surface-muted);
    color: var(--color-text-muted);
    font-size: var(--font-size-xs);
    font-weight: 700;
  }

  .preview-panel,
  .color-panel,
  .suggestions-panel,
  .overview-panel {
    display: grid;
    gap: 0.7rem;
    padding: 0.9rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-bg);
  }

  .symbols-tab-panel {
    display: grid;
    gap: var(--space-4);
  }

  .preview-panel {
    grid-template-columns: auto minmax(0, 1fr);
    align-items: center;
    gap: 0.9rem;
  }

  .preview-panel h3,
  .color-panel h3,
  .suggestions-panel h3,
  .overview-panel h3 {
    margin: 0;
    font-size: var(--font-size-md);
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

  .icon-preview-frame :global(.icon-preview-color) {
    width: 5rem;
    height: 5rem;
    border: 1px solid rgb(0 0 0 / 22%);
    border-radius: 0.35rem;
  }

  .selected-color-value {
    color: var(--color-text-muted);
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: var(--font-size-xs);
  }

  .color-preset-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(2.75rem, 1fr));
    gap: 0.45rem;
  }

  .color-preset {
    display: grid;
    min-width: 2.75rem;
    min-height: 2.75rem;
    padding: 0.2rem;
    place-items: center;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-surface);
    cursor: pointer;
  }

  .color-preset:hover {
    background: var(--color-surface-muted);
  }

  .color-preset.selected {
    border-color: var(--color-accent);
    box-shadow: 0 0 0 2px var(--color-accent);
    background: var(--color-surface-muted);
  }

  .color-preset:focus-visible {
    outline: 2px solid var(--color-accent);
    outline-offset: 2px;
  }

  .color-preset-fill {
    display: block;
    width: 100%;
    height: 100%;
    min-height: 2.05rem;
    border: 1px solid rgb(0 0 0 / 22%);
    border-radius: 0.3rem;
    background: var(--preset-color);
  }

  .free-color-row {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 0.65rem 0.8rem;
  }

  .free-color-picker,
  .hex-color-field {
    display: grid;
    gap: 0.3rem;
  }

  .hex-color-field {
    flex: 0 1 10rem;
  }

  .color-picker-input {
    width: 3rem;
    height: 2.75rem;
    padding: 0.15rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-surface);
    cursor: pointer;
  }

  .color-hex-input {
    width: 100%;
    min-height: 2.5rem;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  }

  .color-hex-error {
    flex-basis: 100%;
    color: var(--color-danger, #dc2626);
    font-size: var(--font-size-xs);
  }

  .preview-symbol-ref {
    margin-left: 0.35rem;
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
  }

  .icon-preview-image {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: contain;
  }

  .icon-preview-text {
    color: var(--color-accent);
    font-size: var(--font-size-xl);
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
    font-size: var(--font-size-sm);
  }

  .extracted-reference {
    display: flex;
    align-items: center;
    gap: 0.55rem;
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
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

  .hint {
    margin: 0;
  }

  .hint {
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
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

  .empty-state,
  .status-text {
    margin: 0.2rem 0 0;
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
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
    font-size: var(--font-size-xs);
    font-weight: 700;
  }

  .search-field {
    flex: 0 1 15rem;
    min-width: 10rem;
  }

  .suggestion-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(8.5rem, 1fr));
    gap: var(--space-2);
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
    font-size: var(--font-size-xs);
    font-weight: 600;
    line-height: 1.25;
  }

  .suggestion-score {
    color: var(--color-text-muted);
    font-size: var(--font-size-xs);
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
    font-size: var(--font-size-sm);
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
    padding: 0.4rem var(--space-1);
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
    font-size: var(--font-size-xs);
    line-height: 1.15;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
  }

  .dialog-footer {
    display: flex;
    flex: 0 0 auto;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    padding: 0.7rem 1.1rem 0.85rem;
    border-top: 1px solid var(--color-border);
    background: var(--color-surface);
  }

  .footer-spacer {
    flex: 1 1 auto;
  }

  @media (max-width: 900px), (pointer: coarse) {
    .icon-editor-dialog {
      width: min(98vw, 62rem);
      max-height: calc(100dvh - 0.75rem);
    }

    .dialog-body {
      gap: 0.85rem;
      padding: 0.85rem 1rem;
    }

    .symbols-tab-panel {
      gap: 0.85rem;
    }

    .preview-panel,
    .color-panel,
    .suggestions-panel,
    .overview-panel {
      padding: 0.75rem;
    }

    .editor-tab {
      min-height: 2.75rem;
    }

    .dialog-footer {
      gap: 0.4rem;
      padding: 0.6rem 0.85rem calc(0.65rem + env(safe-area-inset-bottom));
    }

    .dialog-footer .button {
      flex: 1 1 auto;
      min-height: 2.75rem;
    }

    .footer-spacer {
      display: none;
    }
  }

  @media (max-width: 640px) {
    .preview-panel {
      grid-template-columns: 1fr;
    }

    .compact-preview-shell .preview-panel {
      grid-template-columns: auto minmax(0, 1fr);
    }
  }
</style>
