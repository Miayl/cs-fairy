import { describe, expect, it } from 'vitest';
import { createTouchMagnifierGuard } from './magnifier-suppression';

function touch(identifier: number, clientX: number, clientY: number) {
  return { identifier, clientX, clientY } as Touch;
}

function touchEvent(touches: Touch[], changedTouches: Touch[], target: EventTarget | null = null) {
  let prevented = false;
  const event = {
    touches: touches as unknown as TouchList,
    changedTouches: changedTouches as unknown as TouchList,
    target,
    preventDefault() {
      prevented = true;
    },
  } as unknown as TouchEvent;
  return {
    event,
    get prevented() {
      return prevented;
    },
  };
}

function createGuard(isTarget: (target: EventTarget | null) => boolean = () => true) {
  let time = 0;
  const guard = createTouchMagnifierGuard({
    isTarget,
    now: () => time,
  });
  return {
    guard,
    advance(ms: number) {
      time += ms;
    },
    tap(x: number, y: number, duration = 50) {
      const point = touch(1, x, y);
      const start = touchEvent([point], [point]);
      guard.handleTouchStart(start.event);
      time += duration;
      const end = touchEvent([], [point]);
      guard.handleTouchEnd(end.event);
      return start.prevented;
    },
  };
}

describe('createTouchMagnifierGuard', () => {
  it('suppresses a fast second tap near the first tap', () => {
    const harness = createGuard();
    expect(harness.tap(100, 100)).toBe(false);
    harness.advance(100);
    const point = touch(1, 110, 105);
    const second = touchEvent([point], [point]);
    harness.guard.handleTouchStart(second.event);
    expect(second.prevented).toBe(true);
  });

  it('does not suppress taps after the double-tap window', () => {
    const harness = createGuard();
    harness.tap(100, 100);
    harness.advance(400);
    const point = touch(1, 100, 100);
    const second = touchEvent([point], [point]);
    harness.guard.handleTouchStart(second.event);
    expect(second.prevented).toBe(false);
  });

  it('does not suppress a second tap far away from the first', () => {
    const harness = createGuard();
    harness.tap(100, 100);
    harness.advance(100);
    const point = touch(1, 140, 100);
    const second = touchEvent([point], [point]);
    harness.guard.handleTouchStart(second.event);
    expect(second.prevented).toBe(false);
  });

  it('does not record a moved touch as a tap', () => {
    const harness = createGuard();
    const point = touch(1, 100, 100);
    const start = touchEvent([point], [point]);
    harness.guard.handleTouchStart(start.event);
    const moved = touch(1, 100, 120);
    const move = touchEvent([moved], [moved]);
    harness.guard.handleTouchMove(move.event);
    harness.advance(50);
    const end = touchEvent([], [moved]);
    harness.guard.handleTouchEnd(end.event);
    harness.advance(100);
    const secondPoint = touch(1, 100, 100);
    const second = touchEvent([secondPoint], [secondPoint]);
    harness.guard.handleTouchStart(second.event);
    expect(second.prevented).toBe(false);
  });

  it('does not record a long press as a tap', () => {
    const harness = createGuard();
    harness.tap(100, 100, 800);
    harness.advance(100);
    const point = touch(1, 100, 100);
    const second = touchEvent([point], [point]);
    harness.guard.handleTouchStart(second.event);
    expect(second.prevented).toBe(false);
  });

  it('resets on multitouch and cancellation', () => {
    const harness = createGuard();
    harness.tap(100, 100);
    harness.advance(50);
    const first = touch(1, 100, 100);
    const secondFinger = touch(2, 150, 100);
    const pinch = touchEvent([first, secondFinger], [secondFinger]);
    harness.guard.handleTouchStart(pinch.event);
    expect(pinch.prevented).toBe(false);

    harness.tap(100, 100);
    harness.advance(50);
    const cancel = touchEvent([], [touch(1, 100, 100)]);
    harness.guard.handleTouchCancel(cancel.event);
    harness.advance(50);
    const point = touch(1, 100, 100);
    const second = touchEvent([point], [point]);
    harness.guard.handleTouchStart(second.event);
    expect(second.prevented).toBe(false);
  });

  it('starts a fresh pair after a suppressed touch', () => {
    const harness = createGuard();
    harness.tap(100, 100);
    harness.advance(100);
    const suppressedPoint = touch(1, 100, 100);
    const suppressedStart = touchEvent([suppressedPoint], [suppressedPoint]);
    harness.guard.handleTouchStart(suppressedStart.event);
    expect(suppressedStart.prevented).toBe(true);
    const suppressedEnd = touchEvent([], [suppressedPoint]);
    harness.guard.handleTouchEnd(suppressedEnd.event);
    harness.advance(40);
    const thirdPoint = touch(1, 100, 100);
    const thirdStart = touchEvent([thirdPoint], [thirdPoint]);
    harness.guard.handleTouchStart(thirdStart.event);
    expect(thirdStart.prevented).toBe(false);
  });

  it('ignores targets outside the configured area', () => {
    const harness = createGuard(() => false);
    harness.tap(100, 100);
    harness.advance(100);
    const point = touch(1, 100, 100);
    const second = touchEvent([point], [point]);
    harness.guard.handleTouchStart(second.event);
    expect(second.prevented).toBe(false);
  });
});
