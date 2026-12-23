<script lang="ts">
  import { t } from '../../lib/i18n.svelte';
  import {
    FLOSS_BRANDS,
    type FlossBrandId,
    getFlossBrandLabel,
    STITCH_TYPES,
    type StitchTypeId,
  } from '../../domain/project/model';

  interface Props {
    stitchType?: StitchTypeId;
    count?: string;
    brand?: FlossBrandId;
    number?: string;
    number2?: string;
    layout?: 'two-column' | 'single-column';
    showNumberPlaceholders?: boolean;
  }

  let {
    stitchType = $bindable(),
    count = $bindable(),
    brand = $bindable(),
    number = $bindable(),
    number2 = $bindable(),
    layout = 'two-column',
    showNumberPlaceholders = false,
  }: Props = $props();

  function readDigits(event: Event): string {
    const input = event.currentTarget as HTMLInputElement;
    const digits = input.value.replace(/\D/g, '');
    if (input.value !== digits) input.value = digits;
    return digits;
  }

  function handleCountInput(event: Event): void {
    count = (event.currentTarget as HTMLInputElement).value;
  }

  function handleNumberInput(event: Event): void {
    number = readDigits(event);
  }

  function handleNumber2Input(event: Event): void {
    number2 = readDigits(event);
  }
</script>

<div class={layout === 'two-column' ? 'floss-fields two-column' : 'floss-fields'}>
  <label class="field-label">
    {t('Stichart')}
    <select class="input" bind:value={stitchType}>
      {#each STITCH_TYPES as option (option.id)}
        <option value={option.id}>{option.label}</option>
      {/each}
    </select>
  </label>

  <label class="field-label">
    {t('Anzahl Fäden')}
    <input
      class="input"
      type="number"
      min="1"
      step="1"
      inputmode="numeric"
      required
      value={count}
      oninput={handleCountInput}
    />
  </label>

  <label class="field-label">
    {t('Marke')}
    <select class="input" bind:value={brand}>
      {#each FLOSS_BRANDS as option (option.id)}
        <option value={option.id}>{getFlossBrandLabel(option.id)}</option>
      {/each}
    </select>
  </label>

  <label class="field-label">
    {t('Nummer (optional)')}
    <input
      class="input"
      type="text"
      inputmode="numeric"
      pattern="[0-9]*"
      placeholder={showNumberPlaceholders ? t('z. B. 310') : undefined}
      maxlength="10"
      autocomplete="off"
      value={number}
      oninput={handleNumberInput}
    />
  </label>

  <label class={layout === 'two-column' ? 'field-label wide' : 'field-label'}>
    {t('Blend-Nummer (optional)')}
    <input
      class="input"
      type="text"
      inputmode="numeric"
      pattern="[0-9]*"
      placeholder={showNumberPlaceholders ? t('z. B. 379') : undefined}
      maxlength="10"
      autocomplete="off"
      value={number2}
      oninput={handleNumber2Input}
    />
  </label>
</div>

<style>
  .floss-fields {
    display: grid;
    gap: 0.65rem;
  }

  .floss-fields.two-column {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.55rem 0.6rem;
    align-items: end;
  }

  .floss-fields.two-column .wide {
    grid-column: 1 / -1;
  }
</style>
