import {
  PWA_UPDATE_PROMPT_COOLDOWN_MS,
  PwaUpdateChecker,
  type UpdateCheckEnvironment,
} from './update-check';

type UpdateServiceWorker = (reloadPage?: boolean) => Promise<void>;

function createBrowserUpdateCheckEnvironment(): UpdateCheckEnvironment {
  return {
    now: () => Date.now(),
    isVisible: () => document.visibilityState === 'visible',
    isOnline: () => navigator.onLine,
    addVisibilityListener: (listener) => document.addEventListener('visibilitychange', listener),
    addOnlineListener: (listener) => window.addEventListener('online', listener),
    setTimeout: (callback, delayMs) => window.setTimeout(callback, delayMs),
    clearTimeout: (handle) => window.clearTimeout(handle),
    onError: (error) => console.error('PWA update check failed', error),
  };
}

export class PwaUpdateService {
  needRefresh = $state(false);
  private updateAvailable = false;
  private promptDeferred = false;
  private dismissedAt: number | null = null;
  private updateChecker: PwaUpdateChecker | null = null;
  private updateServiceWorker: UpdateServiceWorker | null = null;
  private registration: Promise<void> | null = null;

  register(): Promise<void> {
    if (this.registration) return this.registration;
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
      this.registration = Promise.resolve();
      return this.registration;
    }
    this.registration = (async () => {
      try {
        const { registerSW } = await import('virtual:pwa-register');
        this.updateServiceWorker = registerSW({
          immediate: true,
          onNeedRefresh: () => {
            this.updateAvailable = true;
            if (!this.promptDeferred) this.needRefresh = true;
          },
          onRegisteredSW: (_swScriptUrl, registration) => {
            if (!registration) return;
            this.updateChecker = new PwaUpdateChecker(
              registration,
              createBrowserUpdateCheckEnvironment(),
            );
          },
          onRegisterError: (error) => {
            console.error('PWA service worker registration failed', error);
          },
        });
      } catch (error) {
        console.error('PWA service worker registration failed', error);
      }
    })();
    return this.registration;
  }

  async applyUpdate(): Promise<void> {
    try {
      await this.updateServiceWorker?.(true);
    } catch (error) {
      console.error('PWA update reload failed', error);
    }
  }

  dismiss(): void {
    this.needRefresh = false;
    if (!this.updateAvailable) return;
    this.promptDeferred = true;
    this.dismissedAt = Date.now();
    this.updateChecker?.pause();
  }

  showPromptOnProjectsOverview(): void {
    if (!this.updateAvailable || !this.promptDeferred) return;
    const dismissedAt = this.dismissedAt ?? 0;
    if (Date.now() - dismissedAt < PWA_UPDATE_PROMPT_COOLDOWN_MS) return;
    this.promptDeferred = false;
    this.dismissedAt = null;
    this.needRefresh = true;
    this.updateChecker?.resume();
  }
}

export const pwaUpdateService = new PwaUpdateService();
