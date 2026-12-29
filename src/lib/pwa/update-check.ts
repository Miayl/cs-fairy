export const PWA_UPDATE_CHECK_INTERVAL_MS = 30 * 60 * 1000;
export const PWA_UPDATE_CHECK_MIN_INTERVAL_MS = 15 * 60 * 1000;
export const PWA_UPDATE_PROMPT_COOLDOWN_MS = 30 * 60 * 1000;

export interface UpdateCheckRegistration {
  update(): Promise<unknown>;
}

export interface UpdateCheckEnvironment {
  now(): number;
  isVisible(): boolean;
  isOnline(): boolean;
  addVisibilityListener(listener: () => void): void;
  addOnlineListener(listener: () => void): void;
  setTimeout(callback: () => void, delayMs: number): number;
  clearTimeout(handle: number): void;
  onError?(error: unknown): void;
}

// The initial update check happens during service worker registration; this
// scheduler handles later checks while the app is in use.
export class PwaUpdateChecker {
  private timer: number | null = null;
  private inFlight = false;
  private paused = false;
  private lastCheckedAt: number;

  constructor(
    private readonly registration: UpdateCheckRegistration,
    private readonly env: UpdateCheckEnvironment,
  ) {
    this.lastCheckedAt = env.now();
    env.addVisibilityListener(() => this.handleVisibilityChange());
    env.addOnlineListener(() => this.handleOnline());
    this.scheduleNextCheck();
  }

  pause(): void {
    this.paused = true;
    this.clearTimer();
  }

  resume(): void {
    if (!this.paused) return;
    this.paused = false;
    this.scheduleNextCheck();
  }

  private canCheck(): boolean {
    return !this.paused && this.env.isVisible() && this.env.isOnline();
  }

  private handleVisibilityChange(): void {
    if (!this.env.isVisible()) {
      this.clearTimer();
      return;
    }
    this.checkIfStale();
    this.scheduleNextCheck();
  }

  private handleOnline(): void {
    this.checkIfStale();
    this.scheduleNextCheck();
  }

  private scheduleNextCheck(): void {
    this.clearTimer();
    if (!this.canCheck()) return;
    this.timer = this.env.setTimeout(() => {
      this.timer = null;
      this.checkIfStale();
      this.scheduleNextCheck();
    }, PWA_UPDATE_CHECK_INTERVAL_MS);
  }

  private checkIfStale(): void {
    if (!this.canCheck() || this.inFlight) return;
    const now = this.env.now();
    if (now - this.lastCheckedAt < PWA_UPDATE_CHECK_MIN_INTERVAL_MS) return;
    this.lastCheckedAt = now;
    this.inFlight = true;
    void this.registration
      .update()
      .catch((error: unknown) => this.env.onError?.(error))
      .finally(() => {
        this.inFlight = false;
      });
  }

  private clearTimer(): void {
    if (this.timer === null) return;
    this.env.clearTimeout(this.timer);
    this.timer = null;
  }
}
