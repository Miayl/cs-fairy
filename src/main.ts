import { mount } from 'svelte';
import App from './App.svelte';
import './app.css';

// Images are app content only: block browser context menus and desktop dragging.
for (const eventName of ['contextmenu', 'dragstart'] as const) {
  document.addEventListener(
    eventName,
    (event) => {
      if (event.target instanceof HTMLImageElement) event.preventDefault();
    },
    { capture: true },
  );
}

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
