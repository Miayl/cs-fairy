export interface TouchMagnifierGuardOptions {
  isTarget: (target: EventTarget | null) => boolean;
  now?: () => number;
}

export interface TouchMagnifierGuard {
  handleTouchStart(event: TouchEvent): void;
  handleTouchMove(event: TouchEvent): void;
  handleTouchEnd(event: TouchEvent): void;
  handleTouchCancel(event: TouchEvent): void;
}

const MAX_TAP_DURATION_MS = 700;
const DOUBLE_TAP_WINDOW_MS = 350;
const TAP_MOVE_TOLERANCE_PX = 10;
const DOUBLE_TAP_DISTANCE_PX = 28;

interface PendingTouch {
  identifier: number;
  startX: number;
  startY: number;
  startedAt: number;
  moved: boolean;
}

interface LastTap {
  endedAt: number;
  x: number;
  y: number;
}

function findTouch(list: TouchList, identifier: number): Touch | undefined {
  for (let index = 0; index < list.length; index += 1) {
    const touch = list[index];
    if (touch?.identifier === identifier) return touch;
  }
  return undefined;
}

function exceedsDistance(
  point: { clientX: number; clientY: number },
  x: number,
  y: number,
  limit: number,
): boolean {
  return Math.hypot(point.clientX - x, point.clientY - y) > limit;
}

// iOS/iPadOS shows its text-selection loupe on the second touchstart of a fast
// double tap even with CSS selection and callout rules. Cancelling only that
// second touchstart's default keeps pointer events and scrolling intact.
export function createTouchMagnifierGuard(
  options: TouchMagnifierGuardOptions,
): TouchMagnifierGuard {
  const now = options.now ?? (() => performance.now());
  let pending: PendingTouch | null = null;
  let lastTap: LastTap | null = null;
  let consumed = false;

  const reset = () => {
    pending = null;
    lastTap = null;
    consumed = false;
  };

  return {
    handleTouchStart(event) {
      if (event.touches.length !== 1) {
        reset();
        return;
      }
      const touch = event.changedTouches[0] ?? event.touches[0];
      if (!touch || !options.isTarget(event.target)) {
        reset();
        return;
      }
      const time = now();
      if (lastTap && time - lastTap.endedAt > DOUBLE_TAP_WINDOW_MS) {
        lastTap = null;
      }
      if (
        lastTap &&
        Math.hypot(touch.clientX - lastTap.x, touch.clientY - lastTap.y) <= DOUBLE_TAP_DISTANCE_PX
      ) {
        event.preventDefault();
        consumed = true;
        pending = null;
        lastTap = null;
        return;
      }
      consumed = false;
      pending = {
        identifier: touch.identifier,
        startX: touch.clientX,
        startY: touch.clientY,
        startedAt: time,
        moved: false,
      };
    },
    handleTouchMove(event) {
      if (!pending || consumed) return;
      const touch = findTouch(event.changedTouches, pending.identifier);
      if (!touch) return;
      if (exceedsDistance(touch, pending.startX, pending.startY, TAP_MOVE_TOLERANCE_PX)) {
        pending.moved = true;
      }
    },
    handleTouchEnd(event) {
      if (consumed) {
        consumed = false;
        pending = null;
        return;
      }
      if (!pending) return;
      const touch = findTouch(event.changedTouches, pending.identifier);
      if (!touch) return;
      const endedAt = now();
      const duration = endedAt - pending.startedAt;
      const moved =
        pending.moved ||
        exceedsDistance(touch, pending.startX, pending.startY, TAP_MOVE_TOLERANCE_PX);
      lastTap =
        !moved && duration <= MAX_TAP_DURATION_MS
          ? { endedAt, x: touch.clientX, y: touch.clientY }
          : null;
      pending = null;
    },
    handleTouchCancel() {
      reset();
    },
  };
}
