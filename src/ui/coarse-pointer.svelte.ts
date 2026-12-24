export function createCoarsePointer() {
  let matches = $state(false);

  $effect(() => {
    const query = window.matchMedia('(pointer: coarse)');
    const update = () => {
      matches = query.matches;
    };
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  });

  return {
    get current() {
      return matches;
    },
  };
}
