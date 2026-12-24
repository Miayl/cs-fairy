export function captureFocus(): HTMLElement | null {
  return document.activeElement instanceof HTMLElement ? document.activeElement : null;
}

export function restoreFocus(element: HTMLElement | null): void {
  if (element?.isConnected) {
    element.focus({ preventScroll: true });
  }
}
