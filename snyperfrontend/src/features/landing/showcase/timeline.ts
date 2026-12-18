export const chapters = [
  {
    name: 'AI analysis',
    title: 'Beyond the candlesticks.',
    copy: 'Go beyond a direction. Understand the entry, targets and conditions that would invalidate a market setup.',
    note: 'BTC/USDT · Published demo setup',
    at: 0,
  },
  {
    name: 'Copilot',
    title: 'Follow your curiosity.',
    copy: 'Explore a chart pattern or risk concept at your own pace, with room to ask the questions behind your analysis.',
    note: 'Application capture · Copilot preview',
    at: 0.36,
  },
  {
    name: 'Market sessions',
    title: 'A clearer view of the trading day.',
    copy: 'Put your analysis in the context of the global trading day, with major FX session hours shown in your chosen time zone.',
    note: 'Application snapshots · FX session clock in two time zones',
    at: 0.52,
  },
  {
    name: 'News & calendar',
    title: 'Put a move in context.',
    copy: 'Keep central bank developments and scheduled economic releases in view as you form your market perspective.',
    note: 'Application captures · News and calendar snapshots',
    at: 0.69,
  },
  {
    name: 'Consultation',
    title: 'Bring an expert in.',
    copy: 'Work through a chart and its AI analysis one-on-one with an expert, with time for the questions that matter to you.',
    note: 'Premium consultation · Meetings take place on Google Meet',
    at: 0.87,
  },
];

const transitions = [
  [0.22, 0.32],
  [0.42, 0.49],
  [0.57, 0.64],
  [0.75, 0.84],
] as const;

function ramp(progress: number, from: number, to: number) {
  const t = Math.max(0, Math.min(1, (progress - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

export function showcaseFrame(progress: number) {
  const wipes = transitions.map(([from, to]) => ramp(progress, from, to));
  const beat = wipes.reduce((total, wipe) => total + wipe, 0);
  const travel = wipes.reduce((total, wipe) => total + Math.sin(Math.PI * wipe), 0);
  const spread = 1 - ramp(progress, 0.05, 0.138);
  return {
    chapter: Math.round(beat),
    beat,
    wipes,
    spread,
    pitch: spread * 18 + travel * 6,
    yaw: -spread * 8 + travel * 3,
    roll: -spread * 4,
    scale: 1 + travel * 0.045 - spread * 0.06,
    drift: travel,
    rail: ramp(progress, 0.54, 0.65),
    discussion: ramp(progress, 0.835, 0.917),
    appointment: ramp(progress, 0.93, 0.975),
  };
}

// With the track measured to "end start", release is the point where the sticky stage unpins.
export function showcaseHandoff(progress: number, release: number) {
  const chapterProgress = Math.min(1, progress / release);
  return {
    chapterProgress,
    dock: ramp(chapterProgress, 0.975, 1),
    reveal: ramp(progress, release, release + (1 - release) * 0.5),
  };
}
