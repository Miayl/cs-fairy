import { PwaUpdateChecker, type UpdateCheckEnvironment } from './update-check';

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
            this.promptDeferred = false;
            this.needRefresh = true;
          },
          onRegisteredSW: (_swScriptUrl, registration) => {
            if (!registration) return;
            new PwaUpdateChecker(registration, createBrowserUpdateCheckEnvironment());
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
    this.promptDeferred = this.updateAvailable;
  }

  showPromptOnProjectsOverview(): void {
    if (!this.updateAvailable || !this.promptDeferred) return;
    this.promptDeferred = false;
    this.needRefresh = true;
  }
}

export const pwaUpdateService = new PwaUpdateService();
