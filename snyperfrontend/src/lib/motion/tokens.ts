export const motionTokens = {
  duration: { instant: .08, fast: .12, normal: .18, moderate: .25, slow: .35, chart: .4 },
  easing: {
    standard: [.23, 1, .32, 1],
    enter: [0, 0, .2, 1],
    exit: [.4, 0, 1, 1],
    drawer: [.32, .72, 0, 1],
  },
  spring: {
    responsive: { type: 'spring', stiffness: 500, damping: 40 },
    smooth: { type: 'spring', stiffness: 350, damping: 35 },
  },
  distance: { subtle: 4, small: 8, medium: 16 },
  scale: { pressed: .98, dialogInitial: .98 },
} as const;

export const milliseconds = (seconds: number) => Math.round(seconds * 1000);

export function cssEasing(curve: readonly [number, number, number, number]) {
  return `cubic-bezier(${curve[0]},${curve[1]},${curve[2]},${curve[3]})` as const;
}

export const motionCSS = `:root {
  ${Object.entries(motionTokens.duration).map(([key, value]) => `--motion-${key}: ${milliseconds(value)}ms;`).join('\n')}
  ${Object.entries(motionTokens.easing).map(([key, value]) => `--motion-ease-${key}: ${cssEasing(value)};`).join('\n')}
  ${Object.entries(motionTokens.distance).map(([key, value]) => `--motion-distance-${key}: ${value}px;`).join('\n')}
  --motion-pressed: ${motionTokens.scale.pressed};
  --motion-initial-scale: ${motionTokens.scale.dialogInitial};
}`;
