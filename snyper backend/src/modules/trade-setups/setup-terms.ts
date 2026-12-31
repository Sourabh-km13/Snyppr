import { AuthError } from '../auth/auth.errors.ts';

export const spotSymbols = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT', 'ADAUSDT', 'AVAXUSDT', 'DOGEUSDT'] as const;
export const futuresSymbols = ['XAUUSDT', 'XAGUSDT'] as const;
export const symbols = [...spotSymbols, ...futuresSymbols] as const;
export const isFuturesSymbol = (symbol: string) => futuresSymbols.some(known => known === symbol);
const precision: Record<(typeof symbols)[number], number> = {
  BTCUSDT: 2, ETHUSDT: 2, SOLUSDT: 2, BNBUSDT: 2, XRPUSDT: 4, ADAUSDT: 4, AVAXUSDT: 2, DOGEUSDT: 5, XAUUSDT: 2, XAGUSDT: 2,
};
export const fail = (status: number, code: string, message: string) => new AuthError(status, code, message);
export function readSymbol(input: unknown) {
  const symbol = symbols.find(item => item === input);
  if (!symbol) throw fail(400, 'INVALID_SYMBOL', 'Select a supported Binance market.');
  return symbol;
}
export function readId(value: unknown) {
  if (typeof value !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value)) {
    throw fail(400, 'INVALID_ID', 'A valid request or setup ID is required.');
  }
  return value.toLowerCase();
}
export function units(value: string) {
  const [whole, fractional = ''] = value.split('.');
  return BigInt(whole + fractional.padEnd(8, '0'));
}

export function entryReached(terms: { direction: 'LONG' | 'SHORT'; entryLow: string; entryHigh: string }, price: bigint) {
  return terms.direction === 'LONG' ? price >= units(terms.entryLow) : price <= units(terms.entryHigh);
}

export function fixtureTick(symbol: (typeof symbols)[number]) {
  return '0.' + '0'.repeat(precision[symbol] - 1) + '1';
}

export const setupPriceFields = ['entryLow', 'entryHigh', 'targetOne', 'targetTwo', 'stop'] as const;
const analysisIntervals = ['1m', '3m', '5m', '15m', '30m', '1h', '2h', '4h', '6h', '8h', '12h', '1d', '3d', '1w', '1M'] as const;

export function validateSetupTick(input: Pick<ReturnType<typeof readPublication>, (typeof setupPriceFields)[number]>, tick: string) {
  for (const field of setupPriceFields) {
    if (units(input[field]) % units(tick) !== 0n) {
      throw fail(400, field, 'Enter a price in increments of ' + tick.replace(/(\.\d*?[1-9])0+$/, '$1') + '.');
    }
  }
}
export function readPublication(body: Record<string, unknown>) {
  const id = readId(body.requestId);
  const symbol = readSymbol(body.symbol);
  const direction = body.direction;
  if (direction !== 'LONG' && direction !== 'SHORT') throw fail(400, 'DIRECTION', 'Select a direction.');
  function price(field: string) {
    const value = body[field];
    const format = /^\d{1,12}(?:\.\d{1,8})?$/;
    if (typeof value !== 'string' || !format.test(value.trim()) || units(value.trim()) === 0n) {
      throw fail(400, field, 'Enter a positive decimal price.');
    }
    return value.trim();
  }
  const entryLow = price('entryLow');
  const entryHigh = price('entryHigh');
  const targetOne = price('targetOne');
  const targetTwo = price('targetTwo');
  const stop = price('stop');
  const [lo, hi, one, two, loss] = [entryLow, entryHigh, targetOne, targetTwo, stop].map(units) as [bigint, bigint, bigint, bigint, bigint];
  if (lo > hi) throw fail(400, 'entryHigh', 'The high must be at least the low.');
  if (direction === 'LONG' ? loss >= lo : loss <= hi) throw fail(400, 'stop', 'Place the stop outside the entry zone in the loss direction.');
  if (direction === 'LONG' ? one <= hi : one >= lo) throw fail(400, 'targetOne', 'Place TP1 beyond the entry zone in the target direction.');
  if (direction === 'LONG' ? two <= one : two >= one) throw fail(400, 'targetTwo', 'Place TP2 beyond TP1.');
  const deadline = body.deadline === undefined || body.deadline === null ? null : readDeadline(body.deadline, false);
  const adminAnalysis = typeof body.adminAnalysis === 'string' ? body.adminAnalysis.trim() : '';
  if ((body.adminAnalysis !== undefined && typeof body.adminAnalysis !== 'string') || adminAnalysis.length > 800) {
    throw fail(400, 'adminAnalysis', 'Enter a short analysis of up to 800 characters.');
  }
  const analysisInterval = analysisIntervals.find(interval => interval === body.analysisInterval);
  if (body.analysisInterval != null && body.analysisInterval !== '' && !analysisInterval) {
    throw fail(400, 'analysisInterval', 'Select a supported analysis timeframe.');
  }
  const invalidationNote = typeof body.invalidationNote === 'string' ? body.invalidationNote.trim() : '';
  if ((body.invalidationNote != null && typeof body.invalidationNote !== 'string') || invalidationNote.length > 240) {
    throw fail(400, 'invalidationNote', 'Enter an invalidation note of up to 240 characters.');
  }
  return { id, symbol, direction, entryLow, entryHigh, targetOne, targetTwo, stop, deadline, adminAnalysis: adminAnalysis || null,
    analysisInterval: analysisInterval ?? null, invalidationNote: invalidationNote || null } as const;
}

export function readDeadline(value: unknown, future = true) {
  const date = typeof value === 'string' && /Z$/.test(value) ? new Date(value) : new Date(NaN);
  if (!Number.isFinite(+date) || (future && +date <= Date.now())) throw fail(400, 'deadline', 'Choose an entry deadline in the future.');
  return date;
}
