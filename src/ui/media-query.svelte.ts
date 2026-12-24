export function createMediaQuery(query: string) {
  let matches = $state(typeof window !== 'undefined' && window.matchMedia(query).matches);

  $effect(() => {
    const media = window.matchMedia(query);
    const update = () => {
      matches = media.matches;
    };
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  });

  return {
    get current() {
      return matches;
    },
  };
}
