import type { SetupTerms } from './setup-api';

export const setupLevelPalette = {
  'neo-dark': { entry: '#48D7A3', target: '#BE95FF', stop: '#FF666E', entryFill: '#48D7A322' },
  'neo-light': { entry: '#137858', target: '#6936BC', stop: '#BC2539', entryFill: '#1378581C' },
} as const;

export function setupLevels(terms?: SetupTerms) {
  if (!terms) return [];
  const low = Number(terms.entryLow), high = Number(terms.entryHigh);
  const valid = (price: number) => Number.isFinite(price) && price > 0;
  const entry = valid(low) && valid(high) && low <= high
    ? [
      { key: 'entryHigh', price: high, label: 'Entry zone', kind: 'entry', width: 2, style: 'solid' },
      ...(low < high ? [{ key: 'entryLow', price: low, label: '', kind: 'entry', width: 2, style: 'solid' }] as const : []),
    ] as const : [];
  return ([
    ...entry,
    { key: 'targetOne', price: Number(terms.targetOne), label: 'TP1', kind: 'target', width: 3, style: 'dashed' },
    { key: 'targetTwo', price: Number(terms.targetTwo), label: 'TP2', kind: 'target', width: 2, style: 'dotted' },
    { key: 'stop', price: Number(terms.stop), label: 'SL', kind: 'stop', width: 3, style: 'solid' },
  ] as const).filter(mark => valid(mark.price));
}
