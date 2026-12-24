import { readLocalStorage, writeLocalStorage } from './storage/local-storage';

export type Theme = 'dark' | 'light';

export const THEMES: ReadonlyArray<{ id: Theme; label: string }> = [
  { id: 'light', label: 'Hell' },
  { id: 'dark', label: 'Dunkel' },
];

const STORAGE_KEY = 'cs-fairy.theme';
const DEFAULT_THEME: Theme = 'dark';

function isTheme(value: string | null): value is Theme {
  return value === 'dark' || value === 'light';
}

function loadTheme(): Theme {
  const stored = readLocalStorage(STORAGE_KEY);
  return isTheme(stored) ? stored : DEFAULT_THEME;
}

let currentTheme = $state<Theme>(loadTheme());

function applyDocumentTheme(theme: Theme): void {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = theme;
  }
}

export function getTheme(): Theme {
  return currentTheme;
}

function initDocumentTheme(): void {
  applyDocumentTheme(getTheme());
}

initDocumentTheme();

export function setTheme(next: Theme, persist = true): void {
  if (!isTheme(next)) return;
  currentTheme = next;
  applyDocumentTheme(next);
  if (persist) writeLocalStorage(STORAGE_KEY, next);
}
