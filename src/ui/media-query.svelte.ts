interface MediaQueryState {
  matches: boolean;
}

const mediaStates = new Map<string, MediaQueryState>();

function getMediaQueryState(query: string): MediaQueryState {
  const existing = mediaStates.get(query);
  if (existing) return existing;
  const supported = typeof window !== 'undefined' && typeof window.matchMedia === 'function';
  const media = supported ? window.matchMedia(query) : null;
  const state = $state<MediaQueryState>({ matches: media?.matches ?? false });
  mediaStates.set(query, state);
  if (media) {
    media.addEventListener('change', () => {
      state.matches = media.matches;
    });
  }
  return state;
}

export function createMediaQuery(query: string) {
  const state = getMediaQueryState(query);
  return {
    get current() {
      return state.matches;
    },
  };
}
