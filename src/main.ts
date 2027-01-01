import { mount } from 'svelte';
import App from './App.svelte';
import './app.css';
import { requestPersistentStorage } from './lib/pwa/environment';
import { pwaInstallService } from './lib/pwa/install.svelte';
import { pwaUpdateService } from './lib/pwa/update.svelte';
import { createTouchMagnifierGuard } from './lib/touch/magnifier-suppression';

pwaInstallService.initialize();
void requestPersistentStorage();
if (import.meta.env.PROD) void pwaUpdateService.register();

// Images and image viewports are app content only: block browser context
// menus, desktop dragging and long-press selection outside form fields.
function isImageAreaTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return (
    target instanceof HTMLImageElement ||
    target.closest('.image-viewport, .canvas-viewport') !== null
  );
}

for (const eventName of ['contextmenu', 'dragstart', 'selectstart'] as const) {
  document.addEventListener(
    eventName,
    (event) => {
      if (isImageAreaTarget(event.target)) event.preventDefault();
    },
    { capture: true },
  );
}

// Suppress the iOS/iPadOS text magnifier that WebKit still arms on the second
// touchstart of a fast double tap inside image interactions.
const touchMagnifierGuard = createTouchMagnifierGuard({ isTarget: isImageAreaTarget });
document.addEventListener('touchstart', touchMagnifierGuard.handleTouchStart, {
  capture: true,
  passive: false,
});
document.addEventListener('touchmove', touchMagnifierGuard.handleTouchMove, {
  capture: true,
  passive: true,
});
document.addEventListener('touchend', touchMagnifierGuard.handleTouchEnd, {
  capture: true,
  passive: true,
});
document.addEventListener('touchcancel', touchMagnifierGuard.handleTouchCancel, {
  capture: true,
  passive: true,
});

// Block Safari/iPadOS page pinch zoom; ImageViewport implements its own
// pointer-based zoom inside image areas.
const blockNativeGesture = (event: Event) => event.preventDefault();
for (const eventName of ['gesturestart', 'gesturechange', 'gestureend']) {
  document.addEventListener(eventName, blockNativeGesture, {
    capture: true,
    passive: false,
  });
}

const target = document.getElementById('app');

if (!target) {
  throw new Error('App-Container #app wurde nicht gefunden.');
}

mount(App, { target });
