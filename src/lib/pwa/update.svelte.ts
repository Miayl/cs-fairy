type UpdateServiceWorker = (reloadPage?: boolean) => Promise<void>;

export class PwaUpdateService {
  needRefresh = $state(false);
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
            this.needRefresh = true;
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
  }
}

export const pwaUpdateService = new PwaUpdateService();
