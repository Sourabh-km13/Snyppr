import type { Setup, SetupTerms } from '../charts/setup-api';

export const setupPriceFields = ['entryLow', 'entryHigh', 'targetOne', 'targetTwo', 'stop'] as const;
export type SetupPriceField = (typeof setupPriceFields)[number];
type PriceIssues = Partial<Record<SetupPriceField, string>>;

function decimalUnits(value: string) {
  if (!/^\d{1,12}(?:\.\d{1,8})?$/.test(value)) return undefined;
  const [whole, fraction = ''] = value.split('.');
  const units = BigInt(whole + fraction.padEnd(8, '0'));
  return units > 0n ? units : undefined;
}

/** Match the publication API's decimal precision without rounding prices. */
export function validateSetupPrices(terms: SetupTerms, direction: Setup['direction']): PriceIssues {
  const issues: PriceIssues = {};
  function read(field: SetupPriceField) {
    const value = terms[field].trim();
    const units = decimalUnits(value);
    if (units === undefined) issues[field] = value ? 'Enter a positive decimal price.' : 'Enter a price.';
    return units;
  }

  const low = read('entryLow');
  const high = read('entryHigh');
  const first = read('targetOne');
  const second = read('targetTwo');
  const stop = read('stop');
  if (low !== undefined && high !== undefined && low > high) {
    issues.entryHigh = 'Entry high must be at least the entry low.';
    return issues;
  }
  if (direction === 'LONG') {
    if (stop !== undefined && low !== undefined && stop >= low) issues.stop = 'Stop-loss must be below the entry low for a long.';
    if (first !== undefined && high !== undefined && first <= high) issues.targetOne = 'TP1 must be above the entry high for a long.';
    if (second !== undefined && first !== undefined && second <= first) issues.targetTwo = 'TP2 must be higher than TP1 for a long.';
  } else {
    if (stop !== undefined && high !== undefined && stop <= high) issues.stop = 'Stop-loss must be above the entry high for a short.';
    if (first !== undefined && low !== undefined && first >= low) issues.targetOne = 'TP1 must be below the entry low for a short.';
    if (second !== undefined && first !== undefined && second >= first) issues.targetTwo = 'TP2 must be lower than TP1 for a short.';
  }
  return issues;
}
