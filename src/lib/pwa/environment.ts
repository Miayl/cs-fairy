export type PwaPlatform = 'ios' | 'android' | 'firefox' | 'desktop';

type MatchMedia = (query: string) => Pick<MediaQueryList, 'matches'>;

interface PersistentStorage {
  persisted?: () => Promise<boolean>;
  persist?: () => Promise<boolean>;
}

export function isStandaloneDisplayMode(
  matchMedia: MatchMedia | undefined = typeof window !== 'undefined'
    ? window.matchMedia?.bind(window)
    : undefined,
  navigatorStandalone: unknown = typeof navigator !== 'undefined'
    ? (navigator as Navigator & { standalone?: boolean }).standalone
    : undefined,
): boolean {
  let standalone = false;
  try {
    standalone = Boolean(matchMedia?.('(display-mode: standalone)').matches);
  } catch {
    // Fall back to the iOS navigator flag.
  }
  return standalone || navigatorStandalone === true;
}

export function isIosDevice(userAgent: string, maxTouchPoints = 0, platform = ''): boolean {
  return /iPad|iPhone|iPod/.test(userAgent) || (platform === 'MacIntel' && maxTouchPoints > 1);
}

export function getPwaPlatform(
  userAgent = typeof navigator !== 'undefined' ? navigator.userAgent : '',
  maxTouchPoints = typeof navigator !== 'undefined' ? navigator.maxTouchPoints : 0,
  platform = typeof navigator !== 'undefined' ? navigator.platform : '',
): PwaPlatform {
  if (isIosDevice(userAgent, maxTouchPoints, platform)) return 'ios';
  if (/Android/i.test(userAgent)) return 'android';
  if (/Firefox|FxiOS/i.test(userAgent)) return 'firefox';
  return 'desktop';
}

export async function requestPersistentStorage(
  storage: PersistentStorage | undefined = typeof navigator !== 'undefined'
    ? (navigator.storage as PersistentStorage | undefined)
    : undefined,
): Promise<boolean> {
  if (!storage) return false;
  try {
    if (storage.persisted && (await storage.persisted())) return true;
    return storage.persist ? await storage.persist() : false;
  } catch {
    return false;
  }
}
