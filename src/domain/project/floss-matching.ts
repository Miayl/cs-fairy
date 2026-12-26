import { type FlossBrandId, normalizeFlossNumber, resolveFlossBrand } from './model';

export const KEY_FLOSS_ICON_THRESHOLD = 0.75;
export const KEY_FLOSS_ICON_CONFLICT_THRESHOLD = 0.45;

export interface FlossNumberFields {
  number?: string;
  number2?: string;
}

export interface FlossMatchCandidate extends FlossNumberFields {
  brand?: FlossBrandId;
}

export interface FlossMatchEvaluation {
  numberMatch: boolean;
  numberPartialMatch: boolean;
  iconSimilarity: number | null;
  iconMatch: boolean;
  iconConflict: boolean;
  isMatch: boolean;
}

export interface FlossMatch<T extends FlossMatchCandidate = FlossMatchCandidate> {
  floss: T;
  evaluation: FlossMatchEvaluation;
}

export interface FlossMergePlan {
  number?: string;
  number2?: string;
  brand?: FlossBrandId;
}

export function getNormalizedFlossNumbers(fields: FlossNumberFields): string[] {
  const numbers = [fields.number, fields.number2]
    .map((value) => normalizeFlossNumber(value))
    .filter((value): value is string => value !== undefined);
  return [...new Set(numbers)].sort();
}

export function flossNumberSetsEqual(left: FlossNumberFields, right: FlossNumberFields): boolean {
  const leftNumbers = getNormalizedFlossNumbers(left);
  const rightNumbers = getNormalizedFlossNumbers(right);
  return (
    leftNumbers.length === rightNumbers.length &&
    leftNumbers.every((value, index) => value === rightNumbers[index])
  );
}

export function evaluateFlossMatch(
  floss: FlossMatchCandidate,
  candidate: FlossMatchCandidate,
  iconSimilarity: number | null,
  iconThreshold: number = KEY_FLOSS_ICON_THRESHOLD,
): FlossMatchEvaluation {
  const flossNumbers = getNormalizedFlossNumbers(floss);
  const candidateNumbers = getNormalizedFlossNumbers(candidate);
  const bothHaveNumbers = flossNumbers.length > 0 && candidateNumbers.length > 0;
  const brandMatches = resolveFlossBrand(floss.brand) === resolveFlossBrand(candidate.brand);
  const numberMatch =
    bothHaveNumbers &&
    brandMatches &&
    flossNumbers.length === candidateNumbers.length &&
    flossNumbers.every((value, index) => value === candidateNumbers[index]);
  const numberPartialMatch =
    bothHaveNumbers &&
    brandMatches &&
    flossNumbers.length < candidateNumbers.length &&
    flossNumbers.every((value) => candidateNumbers.includes(value));
  const iconMatch = iconSimilarity !== null && iconSimilarity >= iconThreshold;
  const isMatch = numberMatch || (iconMatch && (!bothHaveNumbers || numberPartialMatch));
  const iconConflict =
    isMatch &&
    numberMatch &&
    iconSimilarity !== null &&
    iconSimilarity < KEY_FLOSS_ICON_CONFLICT_THRESHOLD;

  return {
    numberMatch,
    numberPartialMatch,
    iconSimilarity,
    iconMatch,
    iconConflict,
    isMatch,
  };
}

export function findBestFlossMatch<T extends FlossMatchCandidate>(
  flosses: readonly T[],
  candidate: FlossMatchCandidate,
  getIconSimilarity: (floss: T) => number | null,
  iconThreshold: number = KEY_FLOSS_ICON_THRESHOLD,
): FlossMatch<T> | null {
  const matches: FlossMatch<T>[] = [];
  for (const floss of flosses) {
    const evaluation = evaluateFlossMatch(
      floss,
      candidate,
      getIconSimilarity(floss),
      iconThreshold,
    );
    if (evaluation.isMatch) matches.push({ floss, evaluation });
  }
  matches.sort((left, right) => {
    if (left.evaluation.numberMatch !== right.evaluation.numberMatch) {
      return left.evaluation.numberMatch ? -1 : 1;
    }
    if (left.evaluation.numberPartialMatch !== right.evaluation.numberPartialMatch) {
      return left.evaluation.numberPartialMatch ? -1 : 1;
    }
    return (right.evaluation.iconSimilarity ?? -1) - (left.evaluation.iconSimilarity ?? -1);
  });
  return matches[0] ?? null;
}

export function getFlossMergePlan(
  floss: FlossNumberFields & { brand?: FlossBrandId },
  candidate: FlossNumberFields & { brand?: FlossBrandId },
): FlossMergePlan {
  const plan: FlossMergePlan = {};
  const existingNumbers = getNormalizedFlossNumbers(floss);
  const existingSet = new Set(existingNumbers);
  const orderedCandidateNumbers: string[] = [];
  for (const value of [candidate.number, candidate.number2]) {
    const normalized = normalizeFlossNumber(value);
    if (normalized === undefined || orderedCandidateNumbers.includes(normalized)) continue;
    orderedCandidateNumbers.push(normalized);
  }
  const missingNumbers = orderedCandidateNumbers.filter((value) => !existingSet.has(value));
  if (missingNumbers.length === 0) return plan;

  let nextIndex = 0;
  if (!floss.number) {
    plan.number = missingNumbers[nextIndex];
    nextIndex += 1;
  }
  if (!floss.number2 && nextIndex < missingNumbers.length) {
    plan.number2 = missingNumbers[nextIndex];
    nextIndex += 1;
  }
  if (
    existingNumbers.length === 0 &&
    (plan.number !== undefined || plan.number2 !== undefined) &&
    candidate.brand !== undefined
  ) {
    plan.brand = resolveFlossBrand(candidate.brand);
  }
  return plan;
}
