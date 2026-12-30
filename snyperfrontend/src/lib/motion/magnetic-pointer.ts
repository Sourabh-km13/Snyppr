import type { PointerEvent } from 'react';

export function magneticPointer(event: PointerEvent<HTMLElement>) {
  if (event.pointerType !== 'mouse' ||
      !window.matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)').matches) return;
  const link = event.currentTarget;
  const bounds = link.getBoundingClientRect();
  link.style.setProperty('--magnet-x', `${6 * ((event.clientX - bounds.left) / bounds.width - .5)}px`);
  link.style.setProperty('--magnet-y', `${6 * ((event.clientY - bounds.top) / bounds.height - .5)}px`);
}

export function resetMagnet(event: PointerEvent<HTMLElement>) {
  event.currentTarget.style.removeProperty('--magnet-x');
  event.currentTarget.style.removeProperty('--magnet-y');
}
