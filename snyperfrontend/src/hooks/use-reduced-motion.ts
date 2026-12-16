import { useSyncExternalStore } from 'react';

const preference = '(prefers-reduced-motion: reduce)';
const serverSnapshot = () => true;
let media: MediaQueryList | undefined;
const getMedia = () => media ??= window.matchMedia(preference);

function subscribe(onChange: () => void) {
  const media = getMedia();
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}

export function useReducedMotion() {
  return useSyncExternalStore(subscribe, () => getMedia().matches, serverSnapshot);
}
