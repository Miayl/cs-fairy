import { t } from '../../lib/i18n.svelte';
import { getStitchSymbolById } from '../../lib/symbols/stitch-symbols';
import {
  type Floss,
  getFlossBrandLabel,
  getStitchTypeLabel,
  STITCH_TYPES,
  type StitchTypeId,
} from './model';

export const FLOSS_SORT_MODES = [
  { id: 'default', label: 'Standard' },
  { id: 'stitchType', label: 'Stichart' },
  { id: 'number', label: 'Nummer' },
  { id: 'stitchTypeNumber', label: 'Stichart & Nummer' },
] as const;

export type FlossSortMode = (typeof FLOSS_SORT_MODES)[number]['id'];

export interface FlossListOptions {
  stitchType?: StitchTypeId | '';
  count?: number | '';
  search?: string;
  unassignedOnly?: boolean;
  assignedCellCounts?: Readonly<Record<string, number>>;
  sort?: FlossSortMode;
}

const STITCH_TYPE_ORDER = new Map<string, number>(
  STITCH_TYPES.map((stitchType, index) => [stitchType.id, index]),
);

export function getFlossCountOptions(flosses: readonly Floss[]): number[] {
  return [...new Set(flosses.map((floss) => floss.count))].sort((left, right) => left - right);
}

function getSearchTokens(search: string): string[] {
  return search
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((token) => token.length > 0);
}

function matchesSearch(floss: Floss, tokens: readonly string[]): boolean {
  if (tokens.length === 0) return true;
  const symbol = getStitchSymbolById(floss.symbolId);
  const symbolName = symbol?.name ?? '';
  const haystack = [
    getStitchTypeLabel(floss.stitchType),
    getFlossBrandLabel(floss.brand),
    floss.number ?? '',
    floss.number2 ?? '',
    symbolName,
    symbolName ? t(symbolName) : '',
  ]
    .join(' ')
    .toLowerCase();
  return tokens.every((token) => haystack.includes(token));
}

function compareStitchType(left: Floss, right: Floss): number {
  return (
    (STITCH_TYPE_ORDER.get(left.stitchType) ?? STITCH_TYPES.length) -
    (STITCH_TYPE_ORDER.get(right.stitchType) ?? STITCH_TYPES.length)
  );
}

function compareNumberPart(left: string, right: string): number {
  if (left === right) return 0;
  if (!left) return 1;
  if (!right) return -1;
  return left.localeCompare(right, 'de', { numeric: true });
}

function getSortNumbers(floss: Floss): [primary: string, secondary: string] {
  if (floss.number) return [floss.number, floss.number2 ?? ''];
  if (floss.number2) return [floss.number2, ''];
  return ['', ''];
}

function compareNumbers(left: Floss, right: Floss): number {
  const [leftPrimary, leftSecondary] = getSortNumbers(left);
  const [rightPrimary, rightSecondary] = getSortNumbers(right);
  return (
    compareNumberPart(leftPrimary, rightPrimary) || compareNumberPart(leftSecondary, rightSecondary)
  );
}

function compareFlosses(left: Floss, right: Floss, sort: FlossSortMode): number {
  if (sort === 'stitchType') return compareStitchType(left, right);
  if (sort === 'number') return compareNumbers(left, right);
  if (sort === 'stitchTypeNumber') {
    return compareStitchType(left, right) || compareNumbers(left, right);
  }
  return 0;
}

export function filterAndSortFlosses(
  flosses: readonly Floss[],
  options: FlossListOptions = {},
): Floss[] {
  const {
    stitchType = '',
    count = '',
    search = '',
    unassignedOnly = false,
    assignedCellCounts = {},
    sort = 'default',
  } = options;
  const tokens = getSearchTokens(search);
  const filtered = flosses.filter((floss) => {
    if (stitchType && floss.stitchType !== stitchType) return false;
    if (count !== '' && floss.count !== count) return false;
    if (unassignedOnly && (assignedCellCounts[floss.id] ?? 0) > 0) return false;
    return matchesSearch(floss, tokens);
  });
  if (sort === 'default') return filtered;
  return filtered.sort((left, right) => compareFlosses(left, right, sort));
}
