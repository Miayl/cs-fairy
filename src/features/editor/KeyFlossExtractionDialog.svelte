<script lang="ts">
  import { onMount, tick, untrack } from 'svelte';
  import { fromAction } from 'svelte/attachments';
  import { getImageRotation } from '../../domain/project/image-rotation';
  import type { KeyFlossCandidateChanges } from '../../domain/project/actions';
  import {
    findBestFlossMatch,
    getFlossMergePlan,
    type FlossMergePlan,
    type FlossMatch,
  } from '../../domain/project/floss-matching';
  import {
    DEFAULT_FLOSS_BRAND,
    DEFAULT_FLOSS_COUNT,
    DEFAULT_STITCH_TYPE,
    FLOSS_BRANDS,
    STITCH_TYPES,
    formatFlossStrandCounts,
    getFlossBrandLabel,
    getFlossIconText,
    getFlossNumberLabel,
    getImageDisplayName,
    getStitchTypeLabel,
    isStitchTypeId,
    keyFlossCandidateId,
    keyFlossDiscardId,
    resolveFlossBrand,
    type Floss,
    type FlossBrandId,
    type KeyFlossCandidate,
    type KeyFlossDiscard,
    type KeyFlossDiscardReason,
    type ProjectImage,
    type StitchTypeId,
  } from '../../domain/project/model';
  import { compareIconDataUrls } from '../../lib/image/icon-matching';
  import type {
    KeyLegendSymbolSide,
    NormalizedRegion,
  } from '../../lib/image/key-legend-recognition';
  import type { ProjectRepository } from '../../lib/storage/project-repository';
  import { t } from '../../lib/i18n.svelte';
  import Icon from '../../ui/Icon.svelte';
  import { createMediaQuery } from '../../ui/media-query.svelte.ts';
  import ImageViewport from '../../ui/ImageViewport.svelte';
  import ZoomControls from '../../ui/ZoomControls.svelte';
  import { captureFocus, restoreFocus } from '../../ui/focus-return';
  import { MAX_ZOOM, MIN_ZOOM, ZOOM_STEP } from '../../ui/zoom';
  import { createImageBlobResource } from './image-blob-resource.svelte.ts';

  interface Props {
    keyImages: ProjectImage[];
    flosses: Floss[];
    candidates: KeyFlossCandidate[];
    discards: KeyFlossDiscard[];
    repository: ProjectRepository;
    onSetCandidates: (
      keyImageId: string,
      candidates: KeyFlossCandidate[],
      discards: KeyFlossDiscard[],
    ) => void;
    onUpdateCandidate: (candidateId: string, changes: KeyFlossCandidateChanges) => void;
    onDismissCandidates: (candidateIds: string[]) => void;
    onRemoveDismissedCandidates: (candidateIds: string[]) => void;
    onAcceptCandidates: (candidateIds: string[]) => void;
    onMergeCandidate: (
      candidateId: string,
      flossId: string,
      includeSymbolIcon: boolean,
    ) => void;
    onClose: () => void;
  }

  let {
    keyImages,
    flosses,
    candidates,
    discards,
    repository,
    onSetCandidates,
    onUpdateCandidate,
    onDismissCandidates,
    onRemoveDismissedCandidates,
    onAcceptCandidates,
    onMergeCandidate,
    onClose,
  }: Props = $props();

  type CandidateReview =
    | {
        kind: 'new';
        candidate: KeyFlossCandidate;
        match: null;
        mergePlan: FlossMergePlan;
        iconAction: null;
      }
    | {
        kind: 'existing';
        candidate: KeyFlossCandidate;
        match: FlossMatch<Floss>;
        mergePlan: FlossMergePlan;
        iconAction: 'add' | 'replace' | null;
      };

  type NewReview = Extract<CandidateReview, { kind: 'new' }>;
  type ExistingReview = Extract<CandidateReview, { kind: 'existing' }>;

  interface IconSimilarityEntry {
    candidateIcon?: string;
    flossIcon?: string;
    similarity: number | null;
  }

  function pickInitialKeyImageId(): string {
    const pending = candidates.find((candidate) => !candidate.dismissed);
    if (pending && keyImages.some((image) => image.id === pending.keyImageId)) {
      return pending.keyImageId;
    }
    return keyImages[0]?.id ?? '';
  }

  const CANDIDATE_PAGE_SIZE = 25;
  type ExtractionStep = 'scan' | 'review';

  function initialExtractionStep(keyImageId: string): ExtractionStep {
    const hasExistingData =
      candidates.some((candidate) => candidate.keyImageId === keyImageId) ||
      discards.some((discard) => discard.keyImageId === keyImageId);
    return hasExistingData ? 'review' : 'scan';
  }

  const compactFlowQuery = createMediaQuery('(max-width: 900px), (pointer: coarse)');
  const compactFlow = $derived(compactFlowQuery.current);

  let dialog: HTMLDialogElement | undefined = $state();
  let discardViewer: HTMLDivElement | undefined = $state();
  let returnFocus: HTMLElement | null = null;
  const initialKeyImageId = untrack(() => pickInitialKeyImageId());
  let selectedKeyImageId = $state(initialKeyImageId);
  let extractionStep = $state<ExtractionStep>(
    untrack(() => initialExtractionStep(initialKeyImageId)),
  );
  let candidatePage = $state(1);
  let scanBrand = $state<FlossBrandId>(DEFAULT_FLOSS_BRAND);
  let scanStitchType = $state<StitchTypeId>(DEFAULT_STITCH_TYPE);
  let symbolSide = $state<KeyLegendSymbolSide>('left');
  let region = $state<NormalizedRegion>({ x: 0, y: 0, width: 1, height: 1 });
  let draggingRegion = $state(false);
  let touchDrawMode = $state(false);
  let coarsePointer = $state(false);
  let dragStart: { x: number; y: number } | null = null;
  let dragOrigin: NormalizedRegion | null = null;
  let stageElement: HTMLDivElement | undefined = $state();

  let scanning = $state(false);
  let scanProgress = $state<number | null>(null);
  let scanStatus = $state('');
  let scanError = $state<string | null>(null);
  let keyPreviewZoom = $state(MIN_ZOOM);
  let reviewLegendOpen = $state(true);
  let iconSimilarities = $state<Record<string, IconSimilarityEntry>>({});
  let includeIconByCandidate = $state<Record<string, boolean>>({});

  type DiscardViewerTarget =
    | { kind: 'automatic'; id: string }
    | { kind: 'dismissed'; id: string };

  interface DiscardViewerContent {
    source: string;
    heading: string;
    description: string;
    image?: string;
    imageAlt: string;
    details: Array<{ label: string; value: string }>;
    dismissedCandidateId?: string;
  }

  let viewingDiscard = $state<DiscardViewerTarget | null>(null);

  const selectedKeyImage = $derived(
    keyImages.find((image) => image.id === selectedKeyImageId) ?? keyImages[0] ?? null,
  );
  const keyImage = createImageBlobResource(() => repository, () => selectedKeyImage?.id, {
    notFoundError: 'Legendendatei wurde nicht gefunden.',
    loadError: t('Legende konnte nicht geladen werden.'),
    logLabel: 'key image',
  });
  const regionCoversLegend = $derived(
    region.x <= 0.001 &&
      region.y <= 0.001 &&
      region.width >= 0.999 &&
      region.height >= 0.999,
  );
  const pendingCandidates = $derived(
    candidates.filter(
      (candidate) => candidate.keyImageId === selectedKeyImageId && !candidate.dismissed,
    ),
  );
  const dismissedCandidates = $derived(
    candidates.filter(
      (candidate) => candidate.keyImageId === selectedKeyImageId && candidate.dismissed,
    ),
  );
  const currentDiscards = $derived(
    discards.filter((discard) => discard.keyImageId === selectedKeyImageId),
  );
  const dismissedCount = $derived(dismissedCandidates.length);
  const discardViewerContent = $derived.by<DiscardViewerContent | null>(() => {
    const target = viewingDiscard;
    if (!target) return null;
    if (target.kind === 'automatic') {
      const discard = currentDiscards.find((entry) => entry.id === target.id);
      if (!discard) return null;
      const image = discard.previewImage ?? discard.symbolIcon;
      return {
        source: t('Automatisch verworfen'),
        heading: t('Erkannter Symbolkasten ohne lesbare Nummer'),
        description: `${discardReasonLabel(discard.reason)}. ${t('Der Eintrag wird nicht als Kandidat übernommen.')}`,
        ...(image ? { image } : {}),
        imageAlt: t('Vergrößerte Vorschau des automatisch verworfenen Legendeneintrags'),
        details: [
          { label: t('Grund'), value: discardReasonLabel(discard.reason) },
          {
            label: t('Vorschau'),
            value: discard.previewImage ? t('Symbol und Nummernfeld') : t('Nur Symbol'),
          },
        ],
      };
    }
    const candidate = dismissedCandidates.find((entry) => entry.id === target.id);
    if (!candidate) return null;
    const details = [
      { label: t('Marke'), value: getFlossBrandLabel(candidate.brand) },
      { label: t('Stichart'), value: getStitchTypeLabel(candidate.stitchType) },
      { label: t('Nummer'), value: candidate.number ?? '–' },
      { label: t('Blend-Nummer'), value: candidate.number2 ?? '–' },
      { label: t('Anzahl Fäden'), value: String(candidate.count) },
      { label: t('Anzahl Fäden (Blend-Nummer)'), value: candidate.count2 !== undefined ? String(candidate.count2) : '–' },
    ];
    if (candidate.ocrConfidence !== undefined) {
      details.push({
        label: 'OCR',
        value: `${Math.round(candidate.ocrConfidence * 100)} %`,
      });
    }
    return {
      source: t('Verworfener Kandidat'),
      heading: getFlossNumberLabel(candidate) || t('Ohne Nummer'),
      description:
        t('Dieser Kandidat wurde verworfen und bleibt bei erneutem Scan ausgeblendet.'),
      ...(candidate.symbolIcon ? { image: candidate.symbolIcon } : {}),
      imageAlt: candidate.number
        ? t('Symbol des verworfenen Kandidaten Nummer {number}', { number: candidate.number })
        : t('Symbol des verworfenen Kandidaten'),
      details,
      dismissedCandidateId: candidate.id,
    };
  });

  onMount(() => {
    returnFocus = captureFocus();
    dialog?.showModal();
    dialog?.focus({ preventScroll: true });
    coarsePointer =
      window.matchMedia('(any-pointer: coarse)').matches || navigator.maxTouchPoints > 0;
    return () => restoreFocus(returnFocus);
  });

  $effect(() => {
    if (keyImages.length === 0) {
      selectedKeyImageId = '';
      return;
    }
    if (!keyImages.some((image) => image.id === selectedKeyImageId)) {
      selectedKeyImageId = keyImages[0]?.id ?? '';
      region = { x: 0, y: 0, width: 1, height: 1 };
      scanError = null;
    }
  });

  function similarityKey(candidateId: string, flossId: string): string {
    return `${candidateId}|${flossId}`;
  }

  $effect(() => {
    const currentCandidates = pendingCandidates;
    const flossList = flosses;
    const cached = untrack(() => iconSimilarities);
    const pairs: Array<{
      key: string;
      candidateId: string;
      flossId: string;
      candidateIcon: string;
      flossIcon: string;
    }> = [];
    for (const candidate of currentCandidates) {
      if (!candidate.symbolIcon) continue;
      for (const floss of flossList) {
        if (!floss.symbolIcon) continue;
        const key = similarityKey(candidate.id, floss.id);
        const existing = cached[key];
        if (
          existing &&
          existing.candidateIcon === candidate.symbolIcon &&
          existing.flossIcon === floss.symbolIcon
        ) {
          continue;
        }
        pairs.push({
          key,
          candidateId: candidate.id,
          flossId: floss.id,
          candidateIcon: candidate.symbolIcon,
          flossIcon: floss.symbolIcon,
        });
      }
    }
    if (pairs.length === 0) return;

    let cancelled = false;
    Promise.all(
      pairs.map(async (pair) => ({
        ...pair,
        similarity: await compareIconDataUrls(pair.candidateIcon, pair.flossIcon),
      })),
    ).then((results) => {
      if (cancelled) return;
      const next = { ...untrack(() => iconSimilarities) };
      for (const result of results) {
        next[result.key] = {
          candidateIcon: result.candidateIcon,
          flossIcon: result.flossIcon,
          similarity: result.similarity,
        };
      }
      iconSimilarities = next;
    });
    return () => {
      cancelled = true;
    };
  });

  function getIconSimilarity(candidate: KeyFlossCandidate, floss: Floss): number | null {
    const entry = iconSimilarities[similarityKey(candidate.id, floss.id)];
    if (!entry) return null;
    if (entry.candidateIcon !== candidate.symbolIcon || entry.flossIcon !== floss.symbolIcon) {
      return null;
    }
    return entry.similarity;
  }

  const reviewItems = $derived.by<CandidateReview[]>(() =>
    pendingCandidates.map((candidate) => {
      const match = findBestFlossMatch(flosses, candidate, (floss) =>
        getIconSimilarity(candidate, floss),
      );
      if (!match) {
        return {
          kind: 'new',
          candidate,
          match: null,
          mergePlan: {},
          iconAction: null,
        };
      }
      const mergePlan = getFlossMergePlan(match.floss, candidate);
      const iconAction =
        candidate.symbolIcon && candidate.symbolIcon !== match.floss.symbolIcon
          ? match.floss.symbolIcon
            ? 'replace'
            : 'add'
          : null;
      return {
        kind: 'existing',
        candidate,
        match,
        mergePlan,
        iconAction,
      };
    }),
  );
  const newReviews = $derived(
    reviewItems.filter((review): review is NewReview => review.kind === 'new'),
  );
  const existingReviews = $derived(
    reviewItems.filter((review): review is ExistingReview => review.kind === 'existing'),
  );
  const candidatePageCount = $derived(
    compactFlow
      ? Math.max(
          1,
          Math.ceil(
            Math.max(newReviews.length, existingReviews.length) / CANDIDATE_PAGE_SIZE,
          ),
        )
      : 1,
  );
  const currentCandidatePage = $derived(Math.min(candidatePage, candidatePageCount));
  const visibleNewReviews = $derived(
    compactFlow
      ? newReviews.slice(
          (currentCandidatePage - 1) * CANDIDATE_PAGE_SIZE,
          currentCandidatePage * CANDIDATE_PAGE_SIZE,
        )
      : newReviews,
  );
  const visibleExistingReviews = $derived(
    compactFlow
      ? existingReviews.slice(
          (currentCandidatePage - 1) * CANDIDATE_PAGE_SIZE,
          currentCandidatePage * CANDIDATE_PAGE_SIZE,
        )
      : existingReviews,
  );
  const showCandidatePagination = $derived(candidatePageCount > 1);

  $effect(() => {
    if (candidatePage > candidatePageCount) candidatePage = candidatePageCount;
  });

  $effect(() => {
    const target = viewingDiscard;
    if (!target) return;
    const opener = captureFocus();
    void tick().then(() => {
      if (viewingDiscard === target) discardViewer?.focus({ preventScroll: true });
    });
    return () => restoreFocus(opener);
  });

  function handleDiscardViewerKeyDown(event: KeyboardEvent): void {
    if (event.key !== 'Tab' || !discardViewer) return;
    const focusable = [
      ...discardViewer.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    ];
    if (focusable.length === 0) {
      event.preventDefault();
      discardViewer.focus();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (!first || !last) return;
    const active = document.activeElement;
    if (event.shiftKey) {
      if (active === first || active === discardViewer || !discardViewer.contains(active)) {
        event.preventDefault();
        last.focus();
      }
    } else if (active === last || !discardViewer.contains(active)) {
      event.preventDefault();
      first.focus();
    }
  }

  function resetRegion(): void {
    region = { x: 0, y: 0, width: 1, height: 1 };
    dragStart = null;
    dragOrigin = null;
    draggingRegion = false;
    touchDrawMode = false;
  }

  function toggleTouchDrawMode(): void {
    if (scanning) return;
    touchDrawMode = !touchDrawMode;
  }

  function pointerToNormalized(event: PointerEvent): { x: number; y: number } | null {
    if (!stageElement) return null;
    const rect = stageElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
      x: Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)),
      y: Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height)),
    };
  }

  function handleRegionPointerDown(event: PointerEvent): void {
    if (scanning) return;
    if (event.pointerType === 'touch') {
      // On touch devices a one-finger drag pans the legend preview. Drawing
      // a new scan region only starts after explicitly enabling draw mode.
      if (!touchDrawMode) return;
      event.preventDefault();
      event.stopPropagation();
      if (!event.isPrimary) return;
    } else {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      if (!event.isPrimary) return;
    }
    const point = pointerToNormalized(event);
    if (!point || !stageElement) return;
    event.preventDefault();
    event.stopPropagation();
    try {
      stageElement.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic or already-ended pointers may not support capture.
    }
    dragStart = point;
    dragOrigin = { ...region };
    draggingRegion = true;
    region = { x: point.x, y: point.y, width: 0, height: 0 };
  }

  function handleRegionPointerMove(event: PointerEvent): void {
    if (!draggingRegion || !dragStart) return;
    const point = pointerToNormalized(event);
    if (!point) return;
    event.preventDefault();
    event.stopPropagation();
    region = {
      x: Math.min(dragStart.x, point.x),
      y: Math.min(dragStart.y, point.y),
      width: Math.abs(point.x - dragStart.x),
      height: Math.abs(point.y - dragStart.y),
    };
  }

  function finishRegionDrag(event: PointerEvent): void {
    if (!draggingRegion) return;
    if (stageElement?.hasPointerCapture(event.pointerId)) {
      stageElement.releasePointerCapture(event.pointerId);
    }
    if (region.width < 0.03 || region.height < 0.03) {
      region = dragOrigin ?? { x: 0, y: 0, width: 1, height: 1 };
    }
    draggingRegion = false;
    dragStart = null;
    dragOrigin = null;
    scanError = null;
    if (event.pointerType === 'touch') touchDrawMode = false;
  }

  function handleKeyImageSelect(event: Event): void {
    selectedKeyImageId = (event.currentTarget as HTMLSelectElement).value;
    extractionStep = initialExtractionStep(selectedKeyImageId);
    candidatePage = 1;
    viewingDiscard = null;
    resetRegion();
    keyPreviewZoom = MIN_ZOOM;
    scanError = null;
    scanStatus = '';
    scanProgress = null;
  }

  function zoomInKeyPreview(): void {
    keyPreviewZoom = Math.min(MAX_ZOOM, keyPreviewZoom + ZOOM_STEP);
  }

  function zoomOutKeyPreview(): void {
    keyPreviewZoom = Math.max(MIN_ZOOM, keyPreviewZoom - ZOOM_STEP);
  }

  function resetKeyPreviewZoom(): void {
    keyPreviewZoom = MIN_ZOOM;
  }

  function handleScanProgress(progress: number, status: string): void {
    scanProgress = progress;
    if (status.includes('recogn')) {
      scanStatus = t('Nummern werden erkannt');
    } else if (status.includes('load') || status.includes('init')) {
      scanStatus = t('OCR wird vorbereitet');
    } else {
      scanStatus = t('OCR läuft');
    }
  }

  async function handleScan(): Promise<void> {
    if (!selectedKeyImageId || !keyImage.url || scanning) return;
    if (region.width < 0.03 || region.height < 0.03) {
      scanError = t('Bitte zuerst den Legendenbereich in der Legende aufziehen.');
      return;
    }
    scanning = true;
    scanError = null;
    scanProgress = 0;
    candidatePage = 1;
    includeIconByCandidate = {};
    scanStatus = t('OCR wird vorbereitet');

    try {
      const { scanKeyLegendDetailed } = await import('../../lib/image/key-legend-recognition');
      const result = await scanKeyLegendDetailed(keyImage.url, region, {
        symbolSide,
        rotation: getImageRotation(selectedKeyImage),
        onProgress: handleScanProgress,
      });
      const scannedDiscards: KeyFlossDiscard[] = result.discarded.map((entry, index) => ({
        id: keyFlossDiscardId(selectedKeyImageId, index),
        keyImageId: selectedKeyImageId,
        reason: entry.reason,
        ...(entry.symbolIcon ? { symbolIcon: entry.symbolIcon } : {}),
        ...(entry.previewImage ? { previewImage: entry.previewImage } : {}),
      }));
      if (result.entries.length === 0) {
        if (scannedDiscards.length > 0) {
          onSetCandidates(selectedKeyImageId, pendingCandidates, scannedDiscards);
          candidatePage = 1;
          if (compactFlow) extractionStep = 'review';
          scanError = t(
            'Keine Garnnummern erkannt. Automatisch verworfene Symbolkästen werden unten angezeigt.',
          );
        } else {
          scanError = t(
            'Keine Garnnummern erkannt. Bitte den Bereich enger um die Legende wählen, die Symbolspalte prüfen und erneut scannen.',
          );
        }
        scanStatus = '';
        return;
      }
      const scannedCandidates: KeyFlossCandidate[] = result.entries.map((entry, index) => ({
        id: keyFlossCandidateId(selectedKeyImageId, index),
        keyImageId: selectedKeyImageId,
        brand: scanBrand,
        stitchType: scanStitchType,
        count: entry.count ?? DEFAULT_FLOSS_COUNT,
        ...(entry.count2 !== undefined ? { count2: entry.count2 } : {}),
        number: entry.number,
        number2: entry.number2,
        symbolIcon: entry.symbolIcon,
        ocrConfidence: entry.ocrConfidence,
        dismissed: false,
      }));
      onSetCandidates(selectedKeyImageId, scannedCandidates, scannedDiscards);
      candidatePage = 1;
      if (compactFlow) extractionStep = 'review';
      scanStatus = '';
    } catch (error) {
      console.error('Failed to scan key legend', error);
      scanError = t(
        'Legende konnte nicht gelesen werden. Bitte Bereich prüfen und erneut versuchen.',
      );
    } finally {
      scanning = false;
      scanProgress = null;
    }
  }

  function handleNumberChange(
    candidateId: string,
    field: 'number' | 'number2',
    event: Event,
  ): void {
    const input = event.currentTarget as HTMLInputElement;
    const digits = input.value.replace(/\D/g, '');
    if (input.value !== digits) input.value = digits;
    if (field === 'number') onUpdateCandidate(candidateId, { number: digits });
    else onUpdateCandidate(candidateId, { number2: digits });
  }

  function handleStitchTypeChange(candidateId: string, event: Event): void {
    const value = (event.currentTarget as HTMLSelectElement).value;
    if (isStitchTypeId(value)) onUpdateCandidate(candidateId, { stitchType: value });
  }

  function handleCandidateCountChange(
    candidateId: string,
    field: 'count' | 'count2',
    event: Event,
  ): void {
    const input = event.currentTarget as HTMLInputElement;
    if (field === 'count2' && input.value.trim() === '') {
      onUpdateCandidate(candidateId, { count2: null });
      return;
    }
    const count = Number(input.value);
    if (Number.isInteger(count) && count >= 1) {
      onUpdateCandidate(candidateId, field === 'count' ? { count } : { count2: count });
      return;
    }
    const candidate = candidates.find((entry) => entry.id === candidateId);
    if (field === 'count2') {
      input.value = candidate?.count2 !== undefined ? String(candidate.count2) : '';
    } else {
      input.value = String(candidate?.count ?? DEFAULT_FLOSS_COUNT);
    }
  }

  function handleIncludeIcon(candidateId: string, event: Event): void {
    includeIconByCandidate = {
      ...includeIconByCandidate,
      [candidateId]: (event.currentTarget as HTMLInputElement).checked,
    };
  }

  function isIconIncluded(candidateId: string): boolean {
    return includeIconByCandidate[candidateId] === true;
  }

  function mergeChangeLabels(review: ExistingReview): string[] {
    const plan = review.mergePlan;
    const floss = review.match.floss;
    const labels: string[] = [];
    if (plan.number !== undefined && !floss.number) {
      labels.push(`${t('Nummer')}: ${plan.number}`);
    }
    if (plan.number2 !== undefined && !floss.number2) {
      labels.push(`${t('Blend-Nummer')}: ${plan.number2}`);
    }
    if (
      plan.brand !== undefined &&
      resolveFlossBrand(floss.brand) !== resolveFlossBrand(plan.brand)
    ) {
      labels.push(`${t('Marke')}: ${getFlossBrandLabel(plan.brand)}`);
    }
    return labels;
  }

  function canMergeCandidate(review: ExistingReview): boolean {
    const hasFieldChanges = mergeChangeLabels(review).length > 0;
    const includeIcon = review.iconAction !== null && isIconIncluded(review.candidate.id);
    return hasFieldChanges || includeIcon;
  }

  function handleMergeCandidate(review: ExistingReview): void {
    if (!canMergeCandidate(review)) return;
    const includeIcon = review.iconAction !== null && isIconIncluded(review.candidate.id);
    onMergeCandidate(review.candidate.id, review.match.floss.id, includeIcon);
    includeIconByCandidate = { ...includeIconByCandidate, [review.candidate.id]: false };
  }

  function handleAcceptNewCandidates(): void {
    if (newReviews.length === 0) return;
    onAcceptCandidates(newReviews.map((review) => review.candidate.id));
  }

  function candidateOcrLabel(candidate: KeyFlossCandidate): string | null {
    if (candidate.ocrConfidence === undefined) return null;
    const percent = Math.round(candidate.ocrConfidence * 100);
    return candidate.ocrConfidence < 0.6
      ? t('OCR unsicher ({percent} %)', { percent })
      : `OCR ${percent} %`;
  }

  function discardReasonLabel(reason: KeyFlossDiscardReason): string {
    switch (reason) {
      case 'number-area-too-small':
        return t('Kein Platz für ein Nummernfeld neben dem Symbol');
      case 'number-unreadable':
        return t('Im Nummernfeld wurden keine Ziffern erkannt');
      case 'no-number-recognized':
        return t('OCR hat keine Nummer erkannt');
    }
  }

  function openDiscardViewer(kind: DiscardViewerTarget['kind'], id: string): void {
    viewingDiscard = { kind, id };
  }

  function closeDiscardViewer(): void {
    viewingDiscard = null;
  }

  function handleDialogCancel(event: Event): void {
    if (viewingDiscard) {
      event.preventDefault();
      viewingDiscard = null;
    }
  }

  function handleDismissAllPendingCandidates(): void {
    const ids = pendingCandidates.map((candidate) => candidate.id);
    if (ids.length === 0) return;
    onDismissCandidates(ids);
  }

  function handleRemoveDismissedCandidate(candidateId: string): void {
    if (viewingDiscard?.kind === 'dismissed' && viewingDiscard.id === candidateId) {
      viewingDiscard = null;
    }
    onRemoveDismissedCandidates([candidateId]);
  }

  function handleRemoveAllDismissedCandidates(): void {
    const ids = dismissedCandidates.map((candidate) => candidate.id);
    if (ids.length === 0) return;
    if (viewingDiscard?.kind === 'dismissed' && ids.includes(viewingDiscard.id)) {
      viewingDiscard = null;
    }
    onRemoveDismissedCandidates(ids);
  }

  function handleRemoveViewedDismissedCandidate(): void {
    const target = viewingDiscard;
    if (!target || target.kind !== 'dismissed') return;
    handleRemoveDismissedCandidate(target.id);
  }

  function regionClipIndicator(node: HTMLElement, initialRegion: NormalizedRegion) {
    const host = node.parentElement;
    const viewport = host?.querySelector<HTMLElement>('.image-viewport') ?? null;
    const stage = host?.querySelector<HTMLElement>('.image-stage') ?? null;
    const topLine = node.querySelector<HTMLElement>('.clip-top');
    const rightLine = node.querySelector<HTMLElement>('.clip-right');
    const bottomLine = node.querySelector<HTMLElement>('.clip-bottom');
    const leftLine = node.querySelector<HTMLElement>('.clip-left');
    let currentRegion = initialRegion;
    let frame: number | null = null;

    const setLine = (
      line: HTMLElement | null,
      visible: boolean,
      left: number,
      top: number,
      width: number,
      height: number,
    ) => {
      if (!line) return;
      line.style.display = visible ? 'block' : 'none';
      if (!visible) return;
      line.style.left = `${left}px`;
      line.style.top = `${top}px`;
      line.style.width = `${width}px`;
      line.style.height = `${height}px`;
    };

    const update = () => {
      if (!host || !viewport || !stage) return;
      const hostRect = host.getBoundingClientRect();
      const viewportRect = viewport.getBoundingClientRect();
      const stageRect = stage.getBoundingClientRect();
      const visibleLeft = viewportRect.left;
      const visibleTop = viewportRect.top;
      const visibleRight = viewportRect.left + viewport.clientWidth;
      const visibleBottom = viewportRect.top + viewport.clientHeight;
      const regionLeft = stageRect.left + currentRegion.x * stageRect.width;
      const regionTop = stageRect.top + currentRegion.y * stageRect.height;
      const regionRight = regionLeft + currentRegion.width * stageRect.width;
      const regionBottom = regionTop + currentRegion.height * stageRect.height;
      const clipLeft = Math.max(regionLeft, visibleLeft);
      const clipTop = Math.max(regionTop, visibleTop);
      const clipRight = Math.min(regionRight, visibleRight);
      const clipBottom = Math.min(regionBottom, visibleBottom);
      const hasVisibleArea =
        clipRight > clipLeft &&
        clipBottom > clipTop &&
        viewport.clientWidth > 0 &&
        viewport.clientHeight > 0;
      const originX = hostRect.left + host.clientLeft;
      const originY = hostRect.top + host.clientTop;
      const left = clipLeft - originX;
      const top = clipTop - originY;
      const width = clipRight - clipLeft;
      const height = clipBottom - clipTop;
      const tolerance = 0.5;

      setLine(
        topLine,
        hasVisibleArea && regionTop < visibleTop - tolerance,
        left,
        top,
        width,
        2,
      );
      setLine(
        rightLine,
        hasVisibleArea && regionRight > visibleRight + tolerance,
        left + width - 2,
        top,
        2,
        height,
      );
      setLine(
        bottomLine,
        hasVisibleArea && regionBottom > visibleBottom + tolerance,
        left,
        top + height - 2,
        width,
        2,
      );
      setLine(
        leftLine,
        hasVisibleArea && regionLeft < visibleLeft - tolerance,
        left,
        top,
        2,
        height,
      );
    };

    const schedule = () => {
      if (frame !== null) return;
      frame = requestAnimationFrame(() => {
        frame = null;
        update();
      });
    };

    const resizeObserver = new ResizeObserver(schedule);
    if (viewport) {
      viewport.addEventListener('scroll', schedule, { passive: true });
      resizeObserver.observe(viewport);
    }
    if (stage) resizeObserver.observe(stage);
    update();

    return {
      update(nextRegion: NormalizedRegion) {
        currentRegion = nextRegion;
        update();
      },
      destroy() {
        if (frame !== null) cancelAnimationFrame(frame);
        viewport?.removeEventListener('scroll', schedule);
        resizeObserver.disconnect();
      },
    };
  }

  function closeDialog(): void {
    viewingDiscard = null;
    dialog?.close();
  }
</script>

<dialog
  bind:this={dialog}
  class="key-extraction-dialog"
  aria-labelledby="key-extraction-heading"
  tabindex="-1"
  onclose={onClose}
  oncancel={handleDialogCancel}
>
  <div class="dialog-header">
    <div>
      <h2 id="key-extraction-heading">{t('Garne aus Legende extrahieren')}</h2>
      <p class="dialog-subtitle">
        {t('Legendenbereich markieren, Nummern und Symbole im Browser erkennen und mit bestehenden Garnen abgleichen.')}
      </p>
    </div>
    <button
      class="button button-ghost icon-button"
      type="button"
      onclick={closeDialog}
      aria-label={t('Legendenextraktion schließen')}
      title={t('Schließen')}
    >
      <Icon name="close" />
    </button>
  </div>

  {#if compactFlow && keyImages.length > 0}
    <nav class="extraction-steps" aria-label={t('Schritte der Legendenextraktion')}>
      <button
        class={extractionStep === 'scan' ? 'extraction-step active' : 'extraction-step'}
        type="button"
        aria-current={extractionStep === 'scan' ? 'step' : undefined}
        onclick={() => (extractionStep = 'scan')}
      >
        <span class="step-number" aria-hidden="true">1</span>
        <span>{t('Bereich wählen & scannen')}</span>
      </button>
      <button
        class={extractionStep === 'review' ? 'extraction-step active' : 'extraction-step'}
        type="button"
        aria-current={extractionStep === 'review' ? 'step' : undefined}
        onclick={() => (extractionStep = 'review')}
      >
        <span class="step-number" aria-hidden="true">2</span>
        <span>{t('Kandidaten prüfen')}</span>
        {#if pendingCandidates.length > 0}
          <span class="step-count" aria-hidden="true">{pendingCandidates.length}</span>
        {/if}
      </button>
    </nav>
  {/if}

  <div class="dialog-body">
    {#if keyImages.length === 0}
      <p class="empty-state">
        {t('Noch keine Legende vorhanden. Importiere zuerst eine Legende im Schritt „Bilder“.')}
      </p>
    {:else}
      {#if !compactFlow || extractionStep === 'scan'}
        <section class="scan-panel" aria-labelledby="key-scan-heading">
        <h3 id="key-scan-heading">{t('Legende scannen')}</h3>
        <div class="scan-controls">
          <label class="field-label">
            {t('Legende')}
            <select
              class="input"
              value={selectedKeyImage?.id ?? ''}
              onchange={handleKeyImageSelect}
              disabled={scanning}
            >
              {#each keyImages as image (image.id)}
                <option value={image.id}>{getImageDisplayName(image)}</option>
              {/each}
            </select>
          </label>

          <label class="field-label">
            {t('Marke')}
            <select class="input" bind:value={scanBrand} disabled={scanning}>
              {#each FLOSS_BRANDS as brand (brand.id)}
                <option value={brand.id}>{brand.label}</option>
              {/each}
            </select>
          </label>

          <label class="field-label">
            {t('Stichart (Standard)')}
            <select class="input" bind:value={scanStitchType} disabled={scanning}>
              {#each STITCH_TYPES as stitchType (stitchType.id)}
                <option value={stitchType.id}>{t(stitchType.label)}</option>
              {/each}
            </select>
          </label>

          <label class="field-label">
            {t('Symbolspalte')}
            <select class="input" bind:value={symbolSide} disabled={scanning}>
              <option value="left">{t('Links (Nummern rechts)')}</option>
              <option value="right">{t('Rechts (Nummern links)')}</option>
              <option value="above">{t('Oben (Nummern darunter)')}</option>
            </select>
          </label>
        </div>

        <p class="scan-hint">
          {t('Ziehe mit der Maus ein Rechteck um die Legendenzeilen. Die Marke gilt für den gesamten Scan; Stichart, Anzahl Fäden, Nummern und Blend-Nummern lassen sich anschließend pro Kandidat vor der Übernahme anpassen. Bei übereinanderliegenden Legenden (A Symbol, B Sticktechnik, C Farbnummer, D Anzahl Fäden) „Oben (Nummern darunter)“ wählen.')}
        </p>

        <div class="scan-layout">
          <div class="key-image-panel">
            <div class="key-image-toolbar">
              <span class="key-image-label">{t('Legenden-Vorschau')}</span>
              <div class="key-image-tools">
                {#if coarsePointer}
                  <button
                    class={touchDrawMode
                      ? 'button button-small active-toggle'
                      : 'button button-small'}
                    type="button"
                    aria-pressed={touchDrawMode}
                    disabled={scanning}
                    onclick={toggleTouchDrawMode}
                    title={t('Mit einem Finger den Scanbereich aufziehen; danach wieder verschieben und zoomen')}
                  >
                    <Icon name="scan" />
                    {t('Bereich markieren')}
                  </button>
                {/if}
                <ZoomControls
                  zoom={keyPreviewZoom}
                  onZoomIn={zoomInKeyPreview}
                  onZoomOut={zoomOutKeyPreview}
                  onReset={resetKeyPreviewZoom}
                />
              </div>
            </div>
            <div class="key-image-viewport">
              {#if keyImage.loading}
                <p class="status-text">{t('Legende wird geladen …')}</p>
              {:else if keyImage.error}
                <p class="error" role="alert" aria-live="assertive">{keyImage.error}</p>
              {:else if keyImage.url && selectedKeyImage}
                <ImageViewport
                  src={keyImage.url}
                  alt={getImageDisplayName(selectedKeyImage)}
                  title={t('Legendenbereich in der Legende markieren')}
                  rotation={getImageRotation(selectedKeyImage)}
                  bind:zoom={keyPreviewZoom}
                  overlay={regionOverlay}
                  rerasterizeZoom
                />
                {@render regionClipIndicatorMarkup()}
              {/if}
            </div>
          </div>

          <div class="scan-actions">
            <div class="region-status-row">
              <span class="region-status">
                {regionCoversLegend ? t('Gesamte Legende ausgewählt') : t('Bereich markiert')}
              </span>
              {#if !regionCoversLegend}
                <button
                  class="button button-small"
                  type="button"
                  onclick={resetRegion}
                  disabled={scanning}
                >
                  <Icon name="rotate-ccw" />
                  {t('Bereich zurücksetzen')}
                </button>
              {/if}
            </div>
            <p class={compactFlow ? 'region-readout sr-only' : 'region-readout'}>
              {t('Bereich')}: {Math.round(region.x * 100)} % / {Math.round(region.y * 100)} % ·
              {Math.round(region.width * 100)} % × {Math.round(region.height * 100)} %
            </p>
            <button
              class="button button-primary"
              type="button"
              onclick={handleScan}
              disabled={scanning || !keyImage.url}
            >
              <Icon name="scan" />
              {scanning ? t('Legende wird gescannt …') : t('Legende scannen')}
            </button>
            {#if scanning}
              <p class="status-text" role="status" aria-live="polite">
                {scanStatus}
                {#if scanProgress !== null} · {Math.round(scanProgress * 100)} %{/if}
              </p>
            {/if}
            {#if scanError}
              <p class="error" role="alert" aria-live="assertive">{scanError}</p>
            {/if}
            <p class="scan-hint">
              {t('Im Bild zoomen mit den Zoom-Buttons, Mausrad, Doppelklick oder zwei Fingern; mit der rechten Maustaste oder einem Finger verschieben. Am PC den Legendenbereich mit der linken Maustaste aufziehen; auf Touch-Geräten „Bereich markieren“ aktivieren und mit einem Finger aufziehen.')}
            </p>
          </div>
        </div>
        </section>
      {/if}

      {#if !compactFlow || extractionStep === 'review'}
        <section class="review-panel" aria-labelledby="key-review-heading">
          {#if compactFlow && scanError}
            <p class="error" role="alert" aria-live="assertive">{scanError}</p>
          {/if}
          {#if compactFlow}
            <section class="review-legend-panel" aria-labelledby="review-legend-heading">
              <div class="review-legend-toolbar">
                <span id="review-legend-heading" class="key-image-label">
                  {t('Legenden-Vorschau')}
                </span>
                <div class="key-image-tools">
                  {#if reviewLegendOpen}
                    <ZoomControls
                      zoom={keyPreviewZoom}
                      onZoomIn={zoomInKeyPreview}
                      onZoomOut={zoomOutKeyPreview}
                      onReset={resetKeyPreviewZoom}
                    />
                  {/if}
                  <button
                    class={reviewLegendOpen
                      ? 'button button-small active-toggle'
                      : 'button button-small'}
                    type="button"
                    aria-expanded={reviewLegendOpen}
                    aria-controls="review-legend-preview"
                    onclick={() => (reviewLegendOpen = !reviewLegendOpen)}
                  >
                    <Icon name={reviewLegendOpen ? 'arrow-up' : 'arrow-down'} />
                    {reviewLegendOpen ? t('Legende ausblenden') : t('Legende einblenden')}
                  </button>
                </div>
              </div>
              {#if reviewLegendOpen}
                <div id="review-legend-preview" class="key-image-viewport review-legend-viewport">
                  {#if keyImage.loading}
                    <p class="status-text">{t('Legende wird geladen …')}</p>
                  {:else if keyImage.error}
                    <p class="error" role="alert" aria-live="assertive">{keyImage.error}</p>
                  {:else if keyImage.url && selectedKeyImage}
                    <ImageViewport
                      src={keyImage.url}
                      alt={getImageDisplayName(selectedKeyImage)}
                      title={t('Legenden-Vorschau')}
                      rotation={getImageRotation(selectedKeyImage)}
                      bind:zoom={keyPreviewZoom}
                      overlay={staticRegionOverlay}
                      rerasterizeZoom
                    />
                    {@render regionClipIndicatorMarkup()}
                  {/if}
                </div>
              {/if}
            </section>
          {/if}
        <div class="review-heading-row">
          <h3 id="key-review-heading">{t('Erkannte Garne')}</h3>
          <div class="review-heading-actions">
            <span class="review-summary">
              {t('{count} offen', { count: pendingCandidates.length })}{#if dismissedCount > 0}
                · {t('{count} verworfen', { count: dismissedCount })}{/if}{#if currentDiscards.length > 0}
                · {t('{count} automatisch verworfen', { count: currentDiscards.length })}{/if}
            </span>
            {#if pendingCandidates.length > 0 && !compactFlow}
              <button
                class="button button-small"
                type="button"
                onclick={handleDismissAllPendingCandidates}
                title={t('Alle Kandidaten verwerfen')}
              >
                <Icon name="trash" />
                {t('Alle verwerfen')}
              </button>
            {/if}
          </div>
        </div>

        {#if pendingCandidates.length === 0 && currentDiscards.length === 0 && dismissedCandidates.length === 0}
          <p class="empty-state">
            {t('Noch keine Kandidaten für diese Legende. Markiere den Legendenbereich und starte „Legende scannen“.')}
          </p>
        {:else}
          {#if showCandidatePagination}
            {@render candidatePagination()}
          {/if}
          {#if pendingCandidates.length === 0}
            <p class="empty-state">{t('Keine offenen Kandidaten für diese Legende.')}</p>
          {:else}
            {#if visibleNewReviews.length > 0}
              <section class="review-section" aria-labelledby="new-key-floss-heading">
                <div class="section-header">
                  <div>
                    <h4 id="new-key-floss-heading">
                      {t('Neue Garne')}
                      <span class="section-count">{newReviews.length}</span>
                    </h4>
                    <p class="section-hint">
                      {t('Keinem bestehenden Garn zugeordnet. Nummern, Blend-Nummer und Stichart vor dem Übernehmen prüfen.')}
                    </p>
                  </div>
                  {#if newReviews.length > 1 && !compactFlow}
                    <button
                      class="button button-primary button-small"
                      type="button"
                      onclick={handleAcceptNewCandidates}
                    >
                      <Icon name="check" />
                      {t('Alle neuen übernehmen')}
                    </button>
                  {/if}
                </div>

                <div class="key-candidate-list">
                  {#each visibleNewReviews as review (review.candidate.id)}
                    {@render candidateCard(review.candidate, null)}
                  {/each}
                </div>
              </section>
            {/if}

            {#if visibleExistingReviews.length > 0}
              <section class="review-section" aria-labelledby="existing-key-floss-heading">
                <div class="section-header">
                  <div>
                    <h4 id="existing-key-floss-heading">
                      {t('Bereits vorhanden')}
                      <span class="section-count">{existingReviews.length}</span>
                    </h4>
                    <p class="section-hint">
                      {t('Abgleich mit bestehenden Garnen über Marke + Nummern und/oder Symbolbild. Fehlende Angaben werden ergänzt; ein Icon wird nur nach Bestätigung übernommen.')}
                    </p>
                  </div>
                </div>

                <div class="key-candidate-list">
                  {#each visibleExistingReviews as review (review.candidate.id)}
                    {@render candidateCard(review.candidate, review)}
                  {/each}
                </div>
              </section>
            {/if}
            {#if showCandidatePagination}
              {@render candidatePagination()}
            {/if}
          {/if}

          {#if currentDiscards.length > 0}
            <section
              class="review-section discarded-section"
              aria-labelledby="discarded-key-floss-heading"
            >
              <div class="section-header">
                <div>
                  <h4 id="discarded-key-floss-heading">
                    {t('Automatisch verworfen')}
                    <span class="section-count">{currentDiscards.length}</span>
                  </h4>
                  <p class="section-hint">
                    {t('Erkannte Symbolkästen, denen die automatische Erkennung keine Nummer zuordnen konnte. Sie werden nicht als Kandidat übernommen. Vorschau anklicken, um den Ausschnitt vergrößert anzusehen.')}
                  </p>
                </div>
              </div>

              <div class="discarded-grid">
                {#each currentDiscards as discard (discard.id)}
                  <article class="discarded-card">
                    <button
                      class="discarded-preview-button"
                      type="button"
                      onclick={() => openDiscardViewer('automatic', discard.id)}
                      aria-label={t('Automatisch verworfenen Eintrag groß ansehen: {reason}', {
                        reason: discardReasonLabel(discard.reason),
                      })}
                      title={t('Groß ansehen')}
                    >
                      {#if discard.previewImage}
                        <img class="discarded-preview-image" src={discard.previewImage} alt="" />
                      {:else if discard.symbolIcon}
                        <img class="discarded-symbol-icon" src={discard.symbolIcon} alt="" />
                      {:else}
                        <span class="symbol-placeholder">{t('Keine Vorschau')}</span>
                      {/if}
                      <span class="preview-hint">
                        <Icon name="expand" />
                        {t('Groß ansehen')}
                      </span>
                    </button>
                    <div class="discarded-card-body">
                      <span class="meta-badge">{t('Automatisch verworfen')}</span>
                      <p class="discarded-reason">{discardReasonLabel(discard.reason)}</p>
                    </div>
                  </article>
                {/each}
              </div>
            </section>
          {/if}

          {#if dismissedCandidates.length > 0}
            <section
              class="review-section dismissed-section"
              aria-labelledby="dismissed-key-floss-heading"
            >
              <div class="section-header">
                <div>
                  <h4 id="dismissed-key-floss-heading">
                    {t('Verworfene Kandidaten')}
                    <span class="section-count">{dismissedCandidates.length}</span>
                  </h4>
                  <p class="section-hint">
                    {t('Diese Kandidaten bleiben bei erneutem Scan ausgeblendet. Vorschau anklicken, um Symbol und Angaben vergrößert anzusehen. Mit „Entfernen“ verschwinden sie aus dieser Liste und bekommen beim nächsten Scan wieder eine Chance.')}
                  </p>
                </div>
                {#if !compactFlow}
                  <button
                    class="button button-small"
                    type="button"
                    onclick={handleRemoveAllDismissedCandidates}
                    title={t('Alle verworfenen Kandidaten entfernen')}
                  >
                    <Icon name="trash" />
                    {t('Alle entfernen')}
                  </button>
                {/if}
              </div>

              <div class="discarded-grid">
                {#each dismissedCandidates as candidate (candidate.id)}
                  <article class="discarded-card">
                    <button
                      class="discarded-preview-button"
                      type="button"
                      onclick={() => openDiscardViewer('dismissed', candidate.id)}
                      aria-label={t('Verworfenen Kandidaten groß ansehen: {label}', {
                        label:
                          candidate.number || candidate.number2
                            ? `${t('Nummer')} ${getFlossNumberLabel(candidate)}`
                            : t('ohne Nummer'),
                      })}
                      title={t('Groß ansehen')}
                    >
                      {#if candidate.symbolIcon}
                        <img class="discarded-symbol-icon" src={candidate.symbolIcon} alt="" />
                      {:else}
                        <span class="symbol-placeholder">{t('Kein Symbol')}</span>
                      {/if}
                      <span class="preview-hint">
                        <Icon name="expand" />
                        {t('Groß ansehen')}
                      </span>
                    </button>
                    <div class="discarded-card-body">
                      <p class="dismissed-title">
                        {getFlossNumberLabel(candidate) || t('Ohne Nummer')}
                      </p>
                      <p class="discarded-reason">
                        {getStitchTypeLabel(candidate.stitchType)} · {getFlossBrandLabel(
                          candidate.brand,
                        )} · {formatFlossStrandCounts(candidate)}
                      </p>
                      {#if candidateOcrLabel(candidate)}
                        <span class="meta-badge">{candidateOcrLabel(candidate)}</span>
                      {/if}
                      <button
                        class="button button-small dismissed-remove-button"
                        type="button"
                        onclick={() => handleRemoveDismissedCandidate(candidate.id)}
                        aria-label={t('Verworfenen Kandidaten {label} entfernen', {
                          label:
                            candidate.number || candidate.number2
                              ? `${t('Nummer')} ${getFlossNumberLabel(candidate)}`
                              : t('ohne Nummer'),
                        })}
                        title={t('Aus der Liste der verworfenen Kandidaten entfernen; bei erneutem Scan wieder berücksichtigen')}
                      >
                        <Icon name="trash" />
                        {t('Entfernen')}
                      </button>
                    </div>
                  </article>
                {/each}
              </div>
            </section>
          {/if}
        {/if}
        </section>
      {/if}
    {/if}
  </div>

  <div class={compactFlow ? 'dialog-footer compact' : 'dialog-footer'}>
    {#if compactFlow}
      <span class="footer-info">
        {#if extractionStep === 'scan'}
          {regionCoversLegend ? t('Gesamte Legende ausgewählt') : t('Bereich markiert')}
        {:else}
          {t('{count} offen', { count: pendingCandidates.length })}{#if dismissedCount > 0}
            · {t('{count} verworfen', { count: dismissedCount })}{/if}{#if currentDiscards.length > 0}
            · {t('{count} automatisch verworfen', { count: currentDiscards.length })}{/if}
        {/if}
      </span>
      {#if extractionStep === 'review'}
        {#if newReviews.length > 1}
          <button
            class="button button-primary button-small"
            type="button"
            onclick={handleAcceptNewCandidates}
          >
            <Icon name="check" />
            {t('Alle neuen übernehmen')}
          </button>
        {/if}
        {#if pendingCandidates.length > 0}
          <button
            class="button button-small"
            type="button"
            onclick={handleDismissAllPendingCandidates}
          >
            <Icon name="trash" />
            {t('Alle verwerfen')}
          </button>
        {/if}
        {#if dismissedCandidates.length > 0}
          <button
            class="button button-small"
            type="button"
            onclick={handleRemoveAllDismissedCandidates}
          >
            <Icon name="trash" />
            {t('Alle entfernen')}
          </button>
        {/if}
        <button
          class="button button-small"
          type="button"
          onclick={() => (extractionStep = 'scan')}
        >
          <Icon name="scan" />
          {t('Zurück zum Scannen')}
        </button>
      {:else if pendingCandidates.length > 0 || dismissedCandidates.length > 0 || currentDiscards.length > 0}
        <button
          class="button button-primary button-small"
          type="button"
          onclick={() => (extractionStep = 'review')}
        >
          {t('Weiter zu Kandidaten prüfen')}
        </button>
      {/if}
    {:else}
      <span class="footer-info">
        {t('{count} Kandidaten offen', { count: pendingCandidates.length })}
      </span>
    {/if}
    <button class="button" type="button" onclick={closeDialog}>{t('Schließen')}</button>
  </div>

  {#if discardViewerContent}
    <div class="discard-viewer-layer">
      <button
        class="discard-viewer-backdrop"
        type="button"
        tabindex="-1"
        onclick={closeDiscardViewer}
        aria-label={t('Detailansicht schließen')}
      ></button>
      <div
        bind:this={discardViewer}
        class="discard-viewer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="discard-viewer-heading"
        tabindex="-1"
        onkeydown={handleDiscardViewerKeyDown}
      >
        <div class="discard-viewer-header">
          <div>
            <p class="discard-viewer-source">{discardViewerContent.source}</p>
            <h3 id="discard-viewer-heading">{discardViewerContent.heading}</h3>
          </div>
          <button
            class="button button-ghost icon-button"
            type="button"
            onclick={closeDiscardViewer}
            aria-label={t('Detailansicht schließen')}
            title={t('Detailansicht schließen')}
          >
            <Icon name="close" />
          </button>
        </div>
        <div class="discard-viewer-body">
          <div class="discard-viewer-image">
            {#if discardViewerContent.image}
              <img src={discardViewerContent.image} alt={discardViewerContent.imageAlt} />
            {:else}
              <span class="symbol-placeholder">{t('Keine Bildvorschau vorhanden')}</span>
            {/if}
          </div>
          <div class="discard-viewer-details">
            <p>{discardViewerContent.description}</p>
            <dl>
              {#each discardViewerContent.details as detail (detail.label)}
                <div>
                  <dt>{detail.label}</dt>
                  <dd>{detail.value}</dd>
                </div>
              {/each}
            </dl>
            {#if discardViewerContent.dismissedCandidateId}
              <button
                class="button button-small dismissed-remove-button"
                type="button"
                onclick={handleRemoveViewedDismissedCandidate}
                title={t('Aus der Liste der verworfenen Kandidaten entfernen; bei erneutem Scan wieder berücksichtigen')}
              >
                <Icon name="trash" />
                {t('Aus Verworfenen entfernen')}
              </button>
            {/if}
          </div>
        </div>
      </div>
    </div>
  {/if}
</dialog>

{#snippet regionOverlay()}
  <div
    bind:this={stageElement}
    class={draggingRegion ? 'key-region-layer dragging' : 'key-region-layer'}
    role="group"
    aria-label={t('Legendenbereich in der Legende markieren')}
    onpointerdown={handleRegionPointerDown}
    onpointermove={handleRegionPointerMove}
    onpointerup={finishRegionDrag}
    onpointercancel={finishRegionDrag}
  >
    <div
      class="key-region-selection"
      style={`left: ${region.x * 100}%; top: ${region.y * 100}%; width: ${region.width * 100}%; height: ${region.height * 100}%;`}
      aria-hidden="true"
    ></div>
  </div>
{/snippet}

{#snippet staticRegionOverlay()}
  <div class="key-region-layer static" aria-hidden="true">
    <div
      class="key-region-selection"
      style={`left: ${region.x * 100}%; top: ${region.y * 100}%; width: ${region.width * 100}%; height: ${region.height * 100}%;`}
    ></div>
  </div>
{/snippet}

{#snippet regionClipIndicatorMarkup()}
  <div
    class="key-region-clip-indicator"
    {@attach fromAction(regionClipIndicator, () => region)}
    aria-hidden="true"
  >
    <span class="clip-top"></span>
    <span class="clip-right"></span>
    <span class="clip-bottom"></span>
    <span class="clip-left"></span>
  </div>
{/snippet}

{#snippet candidatePagination()}
  <nav class="candidate-pagination" aria-label={t('Kandidaten-Seiten')}>
    <button
      class="button button-small"
      type="button"
      disabled={currentCandidatePage <= 1}
      onclick={() => (candidatePage = Math.max(1, currentCandidatePage - 1))}
    >
      <Icon name="arrow-left" />
      {t('Vorherige Seite')}
    </button>
    <span class="pagination-status">
      {t('Seite {page} von {pages}', {
        page: currentCandidatePage,
        pages: candidatePageCount,
      })}
    </span>
    <button
      class="button button-small"
      type="button"
      disabled={currentCandidatePage >= candidatePageCount}
      onclick={() => (candidatePage = Math.min(candidatePageCount, currentCandidatePage + 1))}
    >
      {t('Nächste Seite')}
      <Icon name="arrow-right" />
    </button>
  </nav>
{/snippet}

{#snippet candidateSymbol(candidate: KeyFlossCandidate, altPrefix: string)}
  <span class="key-symbol-frame">
    {#if candidate.symbolIcon}
      <img
        class="key-symbol-icon"
        src={candidate.symbolIcon}
        alt={candidate.number
          ? t('{prefix} für Nummer {number}', { prefix: altPrefix, number: candidate.number })
          : altPrefix}
      />
    {:else}
      <span class="symbol-placeholder">{t('Kein Symbol')}</span>
    {/if}
  </span>
{/snippet}

{#snippet candidateFields(candidate: KeyFlossCandidate, showStitch: boolean)}
  <div class="candidate-fields">
    <label class="field-label compact-field">
      {t('Nummer')}
      <input
        class="input compact-input"
        type="text"
        inputmode="numeric"
        pattern="[0-9]*"
        maxlength="10"
        autocomplete="off"
        placeholder={t('optional')}
        value={candidate.number ?? ''}
        onchange={(event) => handleNumberChange(candidate.id, 'number', event)}
      />
    </label>
    {#if showStitch}
      <label class="field-label compact-field">
        {t('Anzahl Fäden')}
        <input
          class="input compact-input"
          type="number"
          min="1"
          step="1"
          inputmode="numeric"
          required
          value={candidate.count}
          onchange={(event) => handleCandidateCountChange(candidate.id, 'count', event)}
        />
      </label>
    {/if}
    <label class="field-label compact-field">
      {t('Blend-Nummer')}
      <input
        class="input compact-input"
        type="text"
        inputmode="numeric"
        pattern="[0-9]*"
        maxlength="10"
        autocomplete="off"
        placeholder={t('optional')}
        value={candidate.number2 ?? ''}
        onchange={(event) => handleNumberChange(candidate.id, 'number2', event)}
      />
    </label>
    {#if showStitch}
      <label class="field-label compact-field">
        {t('Anzahl Fäden (Blend-Nummer)')}
        <input
          class="input compact-input"
          type="number"
          min="1"
          step="1"
          inputmode="numeric"
          placeholder={t('optional')}
          value={candidate.count2 !== undefined ? candidate.count2 : ''}
          onchange={(event) => handleCandidateCountChange(candidate.id, 'count2', event)}
        />
      </label>
      <label class="field-label compact-field">
        {t('Stichart')}
        <select
          class="input compact-input"
          value={candidate.stitchType}
          onchange={(event) => handleStitchTypeChange(candidate.id, event)}
        >
          {#each STITCH_TYPES as stitchType (stitchType.id)}
            <option value={stitchType.id}>{t(stitchType.label)}</option>
          {/each}
        </select>
      </label>
    {/if}
  </div>
{/snippet}

{#snippet candidateCard(candidate: KeyFlossCandidate, review: ExistingReview | null)}
  <article class={review ? 'key-candidate-card existing' : 'key-candidate-card new'}>
    <div class="candidate-header">
      {@render candidateSymbol(candidate, t('Erkanntes Symbol'))}
      <div class="candidate-summary">
        <div class="candidate-meta">
          <span class="meta-badge">{getFlossBrandLabel(candidate.brand)}</span>
          {#if candidateOcrLabel(candidate)}
            <span class="meta-badge">{candidateOcrLabel(candidate)}</span>
          {/if}
        </div>
        {@render candidateFields(candidate, review === null)}
      </div>
    </div>

    {#if review}
      <div class="existing-match">
        <div class="symbol-pair">
          <div class="symbol-pair-item">
            <span class="pair-label">{t('Legende')}</span>
            {@render candidateSymbol(candidate, t('Legenden-Symbol'))}
          </div>
          <div class="symbol-pair-item">
            <span class="pair-label">{t('Bestehendes Garn')}</span>
            <span class="key-symbol-frame">
              {#if review.match.floss.symbolIcon}
                <img
                  class="key-symbol-icon"
                  src={review.match.floss.symbolIcon}
                  alt={t('Symbol des bestehenden Garns')}
                />
              {:else}
                <span class="symbol-placeholder">{getFlossIconText(review.match.floss)}</span>
              {/if}
            </span>
          </div>
        </div>

        <div class="existing-details">
          <p class="existing-floss-line">
            <strong>
              {getStitchTypeLabel(review.match.floss.stitchType)} · {getFlossBrandLabel(
                review.match.floss.brand,
              )}
            </strong>
            · {getFlossNumberLabel(review.match.floss) || t('ohne Nummer')} ·
            {formatFlossStrandCounts(review.match.floss)}
          </p>
          <div class="match-badges">
            {#if review.match.evaluation.numberMatch}
              <span class="match-badge">{t('Nummer stimmt überein')}</span>
            {/if}
            {#if review.match.evaluation.numberPartialMatch}
              <span class="match-badge">{t('Nummern passen teilweise')}</span>
            {/if}
            {#if review.match.evaluation.iconMatch}
              <span class="match-badge">
                {t('Symbol ähnlich {percent} %', {
                  percent: Math.round((review.match.evaluation.iconSimilarity ?? 0) * 100),
                })}
              </span>
            {/if}
            {#if review.match.evaluation.iconConflict}
              <span class="match-badge warning">
                {t('Symbol weicht ab ({percent} %)', {
                  percent: Math.round((review.match.evaluation.iconSimilarity ?? 0) * 100),
                })}
              </span>
            {/if}
          </div>

          {#if mergeChangeLabels(review).length > 0}
            <div class="merge-preview">
              <span>{t('Wird ergänzt:')}</span>
              <ul>
                {#each mergeChangeLabels(review) as change (change)}
                  <li>{change}</li>
                {/each}
              </ul>
            </div>
          {:else if !review.iconAction}
            <p class="review-hint">
              {t('Keine fehlenden Angaben. Kandidat kann verworfen oder als neues Garn angelegt werden.')}
            </p>
          {:else}
            <p class="review-hint">{t('Keine fehlenden Nummern oder Marke.')}</p>
          {/if}

          {#if review.iconAction}
            <label class="icon-confirm">
              <input
                type="checkbox"
                checked={isIconIncluded(candidate.id)}
                onchange={(event) => handleIncludeIcon(candidate.id, event)}
              />
              <span>
                {#if review.iconAction === 'add'}
                  {t('Fehlendes Symbol-Icon aus der Legende ergänzen')}
                {:else}
                  {t('Vorhandenes Symbol-Icon durch das Legenden-Icon ersetzen')}
                {/if}
              </span>
            </label>
          {/if}

          <div class="candidate-actions">
            <button
              class="button button-primary button-small"
              type="button"
              disabled={!canMergeCandidate(review)}
              onclick={() => handleMergeCandidate(review)}
              title={t('Fehlende Angaben mit bestätigtem Icon in bestehendes Garn übernehmen')}
            >
              <Icon name="check" />
              {t('Zusammenführen')}
            </button>
            <button
              class="button button-small"
              type="button"
              onclick={() => onAcceptCandidates([candidate.id])}
              title={t('Trotz Übereinstimmung als eigenes neues Garn anlegen')}
            >
              <Icon name="plus" />
              {t('Als neues Garn')}
            </button>
            <button
              class="button button-small"
              type="button"
              onclick={() => onDismissCandidates([candidate.id])}
            >
              <Icon name="close" />
              {t('Verwerfen')}
            </button>
          </div>
        </div>
      </div>
    {:else}
      <div class="candidate-actions">
        <button
          class="button button-primary button-small"
          type="button"
          onclick={() => onAcceptCandidates([candidate.id])}
        >
          <Icon name="check" />
          {t('Übernehmen')}
        </button>
        <button
          class="button button-small"
          type="button"
          onclick={() => onDismissCandidates([candidate.id])}
        >
          <Icon name="close" />
          {t('Verwerfen')}
        </button>
      </div>
    {/if}
  </article>
{/snippet}

<style>
  .key-extraction-dialog {
    width: min(96vw, 68rem);
    max-height: min(92vh, 56rem);
    padding: 0;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface);
    box-shadow: 0 22px 60px rgb(0 0 0 / 40%);
    color: var(--color-text);
  }

  .key-extraction-dialog[open] {
    display: flex;
    flex-direction: column;
  }

  .key-extraction-dialog::backdrop {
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
    margin: var(--space-1) 0 0;
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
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

  .extraction-steps {
    display: grid;
    flex: 0 0 auto;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.45rem;
    padding: 0.6rem 1.1rem;
    border-bottom: 1px solid var(--color-border);
    background: var(--color-surface);
  }

  .extraction-step {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    min-height: 2.75rem;
    padding: 0.45rem 0.6rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-bg);
    color: var(--color-text-muted);
    font: inherit;
    font-size: var(--font-size-sm);
    font-weight: 600;
    text-align: left;
    cursor: pointer;
  }

  .extraction-step.active {
    border-color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 14%, var(--color-bg));
    color: var(--color-text);
  }

  .extraction-step:focus-visible {
    outline: 2px solid var(--color-accent);
    outline-offset: 2px;
  }

  .step-number {
    display: inline-grid;
    flex: 0 0 auto;
    width: 1.5rem;
    height: 1.5rem;
    place-content: center;
    border-radius: 999px;
    background: var(--color-surface-muted);
    color: var(--color-text);
    font-size: var(--font-size-xs);
  }

  .extraction-step.active .step-number {
    background: var(--color-accent);
    color: var(--color-accent-contrast, #fff);
  }

  .step-count {
    display: inline-grid;
    flex: 0 0 auto;
    min-width: 1.4rem;
    height: 1.4rem;
    margin-left: auto;
    place-content: center;
    padding: 0 0.3rem;
    border-radius: 999px;
    background: var(--color-surface-muted);
    color: var(--color-text);
    font-size: var(--font-size-xs);
  }

  .scan-panel,
  .review-panel {
    padding: 0.9rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-bg);
  }

  .scan-panel {
    display: grid;
    gap: 0.7rem;
  }

  /* Block layout lets the sticky legend reference span the full review panel. */
  .review-panel {
    display: block;
  }

  .review-panel > * + * {
    margin-top: 0.7rem;
  }

  .scan-panel h3,
  .review-panel h3 {
    margin: 0;
    font-size: var(--font-size-md);
  }

  .scan-controls {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr));
    gap: 0.65rem;
  }

  .scan-hint,
  .section-hint,
  .review-hint,
  .status-text,
  .empty-state {
    margin: 0;
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
  }

  .scan-layout {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(14rem, 0.55fr);
    gap: 0.85rem;
    align-items: start;
  }

  .key-image-panel {
    display: grid;
    gap: 0.4rem;
    min-width: 0;
  }

  .key-image-toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.4rem;
  }

  .key-image-label {
    color: var(--color-text-muted);
    font-size: var(--font-size-xs);
    font-weight: 600;
  }

  .key-image-tools {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem;
  }

  .key-image-viewport {
    position: relative;
    height: 18rem;
    overflow: hidden;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-surface-muted);
  }

  .key-image-viewport :global(.image-viewport) {
    height: 100%;
    border-radius: 0;
  }

  .key-region-clip-indicator {
    position: absolute;
    inset: 0;
    z-index: 3;
    overflow: hidden;
    pointer-events: none;
  }

  .key-region-clip-indicator span {
    position: absolute;
    display: none;
    pointer-events: none;
    box-shadow: 0 0 0 1px rgb(255 255 255 / 55%);
  }

  /* Dashed edges show where the selected region continues off-screen. */
  .key-region-clip-indicator .clip-top,
  .key-region-clip-indicator .clip-bottom {
    background: repeating-linear-gradient(
      to right,
      var(--color-accent) 0 8px,
      transparent 8px 14px
    );
  }

  .key-region-clip-indicator .clip-left,
  .key-region-clip-indicator .clip-right {
    background: repeating-linear-gradient(
      to bottom,
      var(--color-accent) 0 8px,
      transparent 8px 14px
    );
  }

  .review-legend-panel {
    position: sticky;
    /* Compensate the scroll-container padding so no cells peek above it. */
    top: calc(-1 * var(--space-4));
    z-index: 2;
    display: grid;
    gap: 0.4rem;
    padding-bottom: 0.55rem;
    border-bottom: 1px solid var(--color-border);
    background: var(--color-bg);
  }

  .review-legend-toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.4rem;
  }

  .review-legend-panel .review-legend-viewport {
    height: clamp(8rem, 22dvh, 13rem);
  }

  .key-region-layer {
    position: absolute;
    inset: 0;
    cursor: crosshair;
    touch-action: none;
    user-select: none;
  }

  .key-region-layer.static {
    cursor: default;
    pointer-events: none;
    touch-action: auto;
  }

  .key-region-layer.dragging {
    cursor: crosshair;
  }

  .key-region-selection {
    position: absolute;
    border: 2px solid var(--color-accent);
    background: rgb(124 58 237 / 14%);
    box-shadow: 0 0 0 1px rgb(255 255 255 / 75%);
    pointer-events: none;
  }

  .scan-actions {
    display: grid;
    gap: 0.55rem;
    align-content: start;
  }

  .region-status-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem 0.6rem;
  }

  .region-status {
    color: var(--color-text);
    font-size: var(--font-size-sm);
    font-weight: 600;
  }

  .region-readout {
    margin: 0;
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
    font-variant-numeric: tabular-nums;
  }

  .candidate-pagination {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
  }

  .pagination-status {
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }

  .review-heading-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
  }

  .review-heading-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
  }

  .review-summary {
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
    font-weight: 600;
  }

  .review-section {
    display: grid;
    gap: 0.6rem;
    padding-top: 0.3rem;
  }

  .section-header {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.6rem;
  }

  .section-header h4 {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    margin: 0;
    font-size: var(--font-size-md);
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
  }

  .section-hint {
    margin-top: 0.2rem;
  }

  .key-candidate-list {
    display: grid;
    gap: 0.6rem;
  }

  .discarded-section,
  .dismissed-section {
    padding-top: 0.55rem;
    border-top: 1px dashed var(--color-border);
  }

  .discarded-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(13rem, 1fr));
    gap: 0.6rem;
  }

  .discarded-card {
    display: grid;
    align-content: start;
    overflow: hidden;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-surface);
  }

  .discarded-preview-button {
    position: relative;
    display: grid;
    width: 100%;
    height: 7.5rem;
    place-items: center;
    overflow: hidden;
    padding: var(--space-2);
    border: 0;
    border-bottom: 1px solid var(--color-border);
    border-radius: 0;
    background: #ffffff;
    color: var(--color-text);
    cursor: zoom-in;
  }

  .discarded-preview-button:focus-visible {
    outline: 2px solid var(--color-accent);
    outline-offset: -2px;
  }

  .discarded-preview-image {
    max-width: 100%;
    max-height: 100%;
    object-fit: contain;
  }

  .discarded-symbol-icon {
    width: 5.5rem;
    height: 5.5rem;
    object-fit: contain;
  }

  .preview-hint {
    position: absolute;
    right: 0.35rem;
    bottom: 0.35rem;
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    padding: 0.12rem 0.4rem;
    border: 1px solid rgb(36 33 28 / 28%);
    border-radius: 999px;
    background: rgb(255 255 255 / 95%);
    color: #24211c;
    font-size: var(--font-size-xs);
    font-weight: 600;
    box-shadow: 0 1px 4px rgb(0 0 0 / 18%);
  }

  .preview-hint :global(svg) {
    width: 0.85rem;
    height: 0.85rem;
  }

  .discarded-card-body {
    display: grid;
    align-content: start;
    justify-items: start;
    gap: 0.3rem;
    padding: 0.55rem 0.6rem 0.65rem;
  }

  .dismissed-remove-button {
    justify-self: start;
    margin-top: 0.15rem;
  }

  .dismissed-title {
    margin: 0;
    color: var(--color-text);
    font-size: var(--font-size-md);
    font-weight: 700;
  }

  .discarded-reason {
    margin: 0;
    color: var(--color-text);
    font-size: var(--font-size-sm);
  }

  .discard-viewer-layer {
    position: fixed;
    inset: 0;
    z-index: 20;
    display: grid;
    place-items: center;
    padding: var(--space-4);
  }

  .discard-viewer-backdrop {
    position: absolute;
    inset: 0;
    border: 0;
    background: rgb(20 20 20 / 68%);
    cursor: pointer;
  }

  .discard-viewer {
    position: relative;
    z-index: 1;
    display: grid;
    gap: 0.8rem;
    width: min(94vw, 58rem);
    max-height: min(90vh, 44rem);
    padding: 0.9rem var(--space-4) var(--space-4);
    overflow: auto;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface);
    box-shadow: 0 22px 60px rgb(0 0 0 / 45%);
    color: var(--color-text);
  }

  .discard-viewer-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: var(--space-3);
  }

  .discard-viewer-header h3 {
    margin: 0.1rem 0 0;
    overflow-wrap: anywhere;
    font-size: var(--font-size-md);
  }

  .discard-viewer-source {
    margin: 0;
    color: var(--color-text-muted);
    font-size: var(--font-size-xs);
    font-weight: 700;
    letter-spacing: 0.03em;
    text-transform: uppercase;
  }

  .discard-viewer-body {
    display: grid;
    grid-template-columns: minmax(0, 1.35fr) minmax(14rem, 0.8fr);
    gap: var(--space-4);
    align-items: start;
  }

  .discard-viewer-image {
    display: grid;
    height: clamp(12rem, 42vh, 24rem);
    place-items: center;
    overflow: hidden;
    padding: 0.6rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: #ffffff;
  }

  .discard-viewer-image img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: contain;
  }

  .discard-viewer-details {
    display: grid;
    gap: 0.65rem;
  }

  .discard-viewer-details > p {
    margin: 0;
    color: var(--color-text);
    font-size: var(--font-size-sm);
    line-height: 1.4;
  }

  .discard-viewer-details dl {
    display: grid;
    gap: 0.35rem;
    margin: 0;
  }

  .discard-viewer-details dl > div {
    display: grid;
    grid-template-columns: 7.5rem minmax(0, 1fr);
    gap: var(--space-2);
    padding: 0.35rem 0;
    border-bottom: 1px solid var(--color-border);
    font-size: var(--font-size-sm);
  }

  .discard-viewer-details dt {
    color: var(--color-text-muted);
    font-weight: 600;
  }

  .discard-viewer-details dd {
    margin: 0;
    overflow-wrap: anywhere;
    color: var(--color-text);
    font-weight: 600;
  }

  .key-candidate-card {
    display: grid;
    gap: 0.65rem;
    padding: 0.7rem var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-surface);
  }

  .candidate-header {
    display: flex;
    align-items: flex-start;
    gap: var(--space-3);
    min-width: 0;
  }

  .candidate-summary {
    display: grid;
    flex: 1 1 auto;
    gap: 0.4rem;
    min-width: 0;
  }

  .candidate-meta {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
  }

  .meta-badge,
  .match-badge {
    display: inline-flex;
    align-items: center;
    padding: 0.12rem 0.45rem;
    border: 1px solid var(--color-border);
    border-radius: 999px;
    background: var(--color-surface-muted);
    color: var(--color-text-muted);
    font-size: var(--font-size-xs);
    font-weight: 600;
  }

  .match-badge.warning {
    border-color: var(--color-warning-border);
    background: var(--color-warning-surface);
    color: var(--color-warning);
  }

  .key-symbol-frame {
    display: inline-grid;
    flex: 0 0 auto;
    width: 3.4rem;
    height: 3.4rem;
    place-content: center;
    overflow: hidden;
    border: 1px solid var(--color-border);
    border-radius: 0.4rem;
    background: #ffffff;
    color: var(--color-text-muted);
    font-size: var(--font-size-xs);
    font-weight: 700;
  }

  .key-symbol-icon {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: contain;
  }

  .symbol-placeholder {
    padding: 0.2rem;
    text-align: center;
    line-height: 1.15;
  }

  .candidate-fields {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(8.5rem, 1fr));
    gap: var(--space-2);
  }

  .compact-field {
    gap: 0.2rem;
    font-size: var(--font-size-xs);
  }

  .compact-input {
    padding: 0.35rem var(--space-2);
    font-size: var(--font-size-sm);
  }

  .candidate-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }

  .existing-match {
    display: grid;
    gap: 0.6rem;
    padding-top: 0.55rem;
    border-top: 1px dashed var(--color-border);
  }

  .symbol-pair {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 0.85rem;
  }

  .symbol-pair-item {
    display: grid;
    justify-items: center;
    gap: var(--space-1);
  }

  .pair-label {
    color: var(--color-text-muted);
    font-size: var(--font-size-xs);
    font-weight: 600;
  }

  .existing-details {
    display: grid;
    gap: var(--space-2);
  }

  .existing-floss-line {
    margin: 0;
    color: var(--color-text);
    font-size: var(--font-size-sm);
  }

  .match-badges {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
  }

  .merge-preview {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.35rem;
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
  }

  .merge-preview ul {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .merge-preview li {
    padding: 0.1rem 0.45rem;
    border-radius: 0.25rem;
    background: var(--color-surface-muted);
    color: var(--color-text);
    font-weight: 600;
  }

  .icon-confirm {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    color: var(--color-text);
    font-size: var(--font-size-sm);
    cursor: pointer;
  }

  .icon-confirm input {
    width: 1rem;
    height: 1rem;
    accent-color: var(--color-accent);
  }

  .dialog-footer {
    display: flex;
    flex: 0 0 auto;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-2);
    padding: 0.7rem 1.1rem 0.85rem;
    border-top: 1px solid var(--color-border);
    background: var(--color-surface);
  }

  .footer-info {
    margin-right: auto;
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
  }

  .dialog-footer.compact {
    justify-content: flex-start;
  }

  .dialog-footer.compact .footer-info {
    flex: 1 1 100%;
    margin-right: 0;
  }

  @media (max-width: 900px), (pointer: coarse) {
    .key-extraction-dialog {
      width: min(98vw, 68rem);
      max-height: calc(100dvh - 0.75rem);
    }

    .key-image-viewport {
      height: clamp(16rem, 42dvh, 28rem);
    }

    .scan-layout {
      grid-template-columns: 1fr;
    }

    .discard-viewer-body {
      grid-template-columns: 1fr;
    }

    .dialog-footer {
      flex-wrap: wrap;
    }

    .dialog-footer .button {
      flex: 1 1 auto;
    }
  }

  @media (max-width: 700px) {
    .extraction-steps {
      gap: 0.3rem;
      padding: 0.5rem 0.7rem;
    }

    .extraction-step {
      padding: 0.4rem 0.45rem;
      font-size: var(--font-size-xs);
    }

    .discard-viewer-body {
      grid-template-columns: 1fr;
    }
  }
</style>
