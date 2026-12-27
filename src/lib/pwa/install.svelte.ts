import { isStandaloneDisplayMode } from './environment';

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export class PwaInstallService {
  canPrompt = $state(false);
  installed = $state(false);
  private deferredPrompt: BeforeInstallPromptEvent | null = null;
  private initialized = false;

  initialize(): void {
    if (this.initialized || typeof window === 'undefined') return;
    this.initialized = true;
    this.installed = isStandaloneDisplayMode();

    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      this.deferredPrompt = event as BeforeInstallPromptEvent;
      this.canPrompt = true;
    });
    window.addEventListener('appinstalled', () => {
      this.deferredPrompt = null;
      this.canPrompt = false;
      this.installed = true;
    });
    const displayMode = window.matchMedia?.('(display-mode: standalone)');
    displayMode?.addEventListener?.('change', () => {
      this.installed = isStandaloneDisplayMode();
    });
  }

  async promptInstall(): Promise<boolean> {
    const prompt = this.deferredPrompt;
    if (!prompt) return false;
    this.deferredPrompt = null;
    this.canPrompt = false;
    try {
      await prompt.prompt();
      const choice = await prompt.userChoice;
      if (choice.outcome === 'accepted') {
        this.installed = true;
        return true;
      }
    } catch (error) {
      console.error('PWA install prompt failed', error);
    }
    return false;
  }
}

export const pwaInstallService = new PwaInstallService();
