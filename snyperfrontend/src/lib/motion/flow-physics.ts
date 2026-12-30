export function wrapFlow(position: number, width: number) {
  if (width <= 0) return 0;
  const remainder = ((position % width) + width) % width;
  return remainder === 0 ? 0 : remainder - width;
}

export function flowVelocity(velocity: number, target: number, elapsed: number, inertia: number) {
  if (inertia <= 0) return target;
  return target + (velocity - target) * Math.exp(-Math.max(0, elapsed) / inertia);
}
