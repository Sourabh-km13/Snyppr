export const loomFeatures = [
  {
    name: 'AI setups', position: [61, 58],
    headline: 'Read the reasoning behind each level.',
    description: 'Study the entry zone, targets, and the price level that would invalidate a setup.',
  },
  {
    name: 'Copilot chat', position: [77, 32],
    headline: 'Ask a second question.',
    description: 'Use chat to explore a setup, unpack an unfamiliar term, or ask what would change the analysis.',
  },
  {
    name: 'Crypto charts', position: [85, 42],
    headline: 'See where the idea meets price.',
    description: 'Study candles across timeframes and compare the AI explanation with the chart.',
  },
  {
    name: 'News & calendar', position: [81, 62],
    headline: 'Put a move in context.',
    description: 'Follow market news, scheduled releases, and the trading sessions in which they land.',
  },
  {
    name: 'Consultations', position: [44, 77],
    headline: 'Bring your questions to a session.',
    description: 'Discuss the markets you’re studying in an educational consultation.',
  },
] as const;

export function featureDuringDrag(start: number, distance: number, artworkWidth: number) {
  const count = loomFeatures.length;
  const distancePerFeature = Math.max(44, artworkWidth * .12);
  const steps = Math.sign(distance) * Math.round(Math.abs(distance) / distancePerFeature);
  return ((start + steps) % count + count) % count;
}
