import { describe, expect, it, vi } from 'vitest';
import {
  PWA_UPDATE_CHECK_INTERVAL_MS,
  PWA_UPDATE_CHECK_MIN_INTERVAL_MS,
  PwaUpdateChecker,
  type UpdateCheckEnvironment,
} from './update-check';

interface FakeTimer {
  callback: () => void;
  dueAt: number;
}

class FakeUpdateEnvironment implements UpdateCheckEnvironment {
  visible = true;
  online = true;
  errors: unknown[] = [];
  private currentTime = 0;
  private nextHandle = 1;
  private timers = new Map<number, FakeTimer>();
  private visibilityListeners: Array<() => void> = [];
  private onlineListeners: Array<() => void> = [];

  readonly now = () => this.currentTime;
  readonly isVisible = () => this.visible;
  readonly isOnline = () => this.online;
  readonly onError = (error: unknown) => {
    this.errors.push(error);
  };

  readonly addVisibilityListener = (listener: () => void) => {
    this.visibilityListeners.push(listener);
  };

  readonly addOnlineListener = (listener: () => void) => {
    this.onlineListeners.push(listener);
  };

  readonly setTimeout = (callback: () => void, delayMs: number) => {
    const handle = this.nextHandle++;
    this.timers.set(handle, { callback, dueAt: this.currentTime + delayMs });
    return handle;
  };

  readonly clearTimeout = (handle: number) => {
    this.timers.delete(handle);
  };

  get timerCount(): number {
    return this.timers.size;
  }

  advance(ms: number): void {
    this.currentTime += ms;
    while (true) {
      const due = [...this.timers.entries()]
        .filter(([, timer]) => timer.dueAt <= this.currentTime)
        .sort((left, right) => left[1].dueAt - right[1].dueAt)[0];
      if (!due) break;
      this.timers.delete(due[0]);
      due[1].callback();
    }
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    for (const listener of [...this.visibilityListeners]) listener();
  }

  setOnline(online: boolean): void {
    this.online = online;
    if (online) {
      for (const listener of [...this.onlineListeners]) listener();
    }
  }
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe('PwaUpdateChecker', () => {
  it('checks every 30 minutes while visible and online', async () => {
    const env = new FakeUpdateEnvironment();
    const registration = { update: vi.fn(async () => {}) };
    new PwaUpdateChecker(registration, env);

    env.advance(PWA_UPDATE_CHECK_INTERVAL_MS - 1);
    expect(registration.update).not.toHaveBeenCalled();
    env.advance(1);
    expect(registration.update).toHaveBeenCalledTimes(1);
    await flushMicrotasks();

    env.advance(PWA_UPDATE_CHECK_INTERVAL_MS);
    expect(registration.update).toHaveBeenCalledTimes(2);
  });

  it('pauses checks while hidden and throttles foreground checks', async () => {
    const env = new FakeUpdateEnvironment();
    const registration = { update: vi.fn(async () => {}) };
    new PwaUpdateChecker(registration, env);
    expect(env.timerCount).toBe(1);

    env.setVisible(false);
    expect(env.timerCount).toBe(0);
    env.advance(PWA_UPDATE_CHECK_MIN_INTERVAL_MS - 1);
    env.setVisible(true);
    expect(registration.update).not.toHaveBeenCalled();
    expect(env.timerCount).toBe(1);

    env.setVisible(false);
    env.advance(1);
    env.setVisible(true);
    expect(registration.update).toHaveBeenCalledTimes(1);
    await flushMicrotasks();
  });

  it('skips offline checks and catches up when back online', async () => {
    const env = new FakeUpdateEnvironment();
    const registration = { update: vi.fn(async () => {}) };
    new PwaUpdateChecker(registration, env);

    env.setOnline(false);
    env.advance(PWA_UPDATE_CHECK_INTERVAL_MS);
    expect(registration.update).not.toHaveBeenCalled();
    expect(env.timerCount).toBe(0);

    env.setOnline(true);
    expect(registration.update).toHaveBeenCalledTimes(1);
    expect(env.timerCount).toBe(1);
    await flushMicrotasks();
  });

  it('throttles online checks to once every 15 minutes', async () => {
    const env = new FakeUpdateEnvironment();
    const registration = { update: vi.fn(async () => {}) };
    new PwaUpdateChecker(registration, env);

    env.advance(PWA_UPDATE_CHECK_MIN_INTERVAL_MS - 1);
    env.setOnline(false);
    env.advance(1);
    env.setOnline(true);
    expect(registration.update).toHaveBeenCalledTimes(1);
    await flushMicrotasks();

    env.setOnline(false);
    env.advance(1);
    env.setOnline(true);
    expect(registration.update).toHaveBeenCalledTimes(1);
  });

  it('does not overlap checks while an update is in flight', async () => {
    let resolveUpdate!: () => void;
    const update = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveUpdate = resolve;
        }),
    );
    const env = new FakeUpdateEnvironment();
    new PwaUpdateChecker({ update }, env);

    env.advance(PWA_UPDATE_CHECK_INTERVAL_MS);
    expect(update).toHaveBeenCalledTimes(1);
    env.setVisible(false);
    env.advance(PWA_UPDATE_CHECK_MIN_INTERVAL_MS);
    env.setVisible(true);
    expect(update).toHaveBeenCalledTimes(1);

    resolveUpdate();
    await flushMicrotasks();
  });

  it('pauses checks until resumed', async () => {
    const env = new FakeUpdateEnvironment();
    const registration = { update: vi.fn(async () => {}) };
    const checker = new PwaUpdateChecker(registration, env);

    checker.pause();
    expect(env.timerCount).toBe(0);
    env.advance(PWA_UPDATE_CHECK_INTERVAL_MS * 2);
    env.setVisible(false);
    env.advance(PWA_UPDATE_CHECK_MIN_INTERVAL_MS);
    env.setVisible(true);
    env.setOnline(false);
    env.advance(1);
    env.setOnline(true);
    expect(registration.update).not.toHaveBeenCalled();
    expect(env.timerCount).toBe(0);

    checker.resume();
    expect(env.timerCount).toBe(1);
    env.advance(PWA_UPDATE_CHECK_INTERVAL_MS);
    expect(registration.update).toHaveBeenCalledTimes(1);
    await flushMicrotasks();
  });

  it('reports update failures without stopping later checks', async () => {
    const env = new FakeUpdateEnvironment();
    const error = new Error('offline');
    const update = vi.fn(async () => {
      throw error;
    });
    new PwaUpdateChecker({ update }, env);

    env.advance(PWA_UPDATE_CHECK_INTERVAL_MS);
    await flushMicrotasks();
    expect(env.errors).toEqual([error]);

    env.advance(PWA_UPDATE_CHECK_INTERVAL_MS);
    await flushMicrotasks();
    expect(update).toHaveBeenCalledTimes(2);
  });

  it('does not schedule checks while initially hidden', () => {
    const env = new FakeUpdateEnvironment();
    env.visible = false;
    const update = vi.fn(async () => {});
    new PwaUpdateChecker({ update }, env);

    expect(env.timerCount).toBe(0);
  });
});
