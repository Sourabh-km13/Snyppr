import { AuthError } from '../auth/auth.errors.ts';

export const symbols = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT', 'ADAUSDT', 'AVAXUSDT', 'DOGEUSDT'] as const;
export const intervals = ['5m', '15m', '1h', '4h', '1d'] as const;
const precision: Record<(typeof symbols)[number], number> = {
  BTCUSDT: 2, ETHUSDT: 2, SOLUSDT: 2, BNBUSDT: 2, XRPUSDT: 4, ADAUSDT: 4, AVAXUSDT: 2, DOGEUSDT: 5,
};
export const fail = (status: number, code: string, message: string) => new AuthError(status, code, message);
export function readSymbol(input: unknown) {
  const symbol = symbols.find(item => item === input);
  if (!symbol) throw fail(400, 'INVALID_SYMBOL', 'Select a supported Binance Spot pair.');
  return symbol;
}
export function readId(value: unknown) {
  if (typeof value !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value)) {
    throw fail(400, 'INVALID_ID', 'A valid request or setup ID is required.');
  }
  return value;
}
export function units(value: string) {
  const [whole, fractional = ''] = value.split('.');
  return BigInt(whole + fractional.padEnd(8, '0'));
}
export function readPublication(body: Record<string, unknown>) {
  const id = readId(body.requestId);
  const symbol = readSymbol(body.symbol);
  const direction = body.direction;
  if (direction !== 'LONG' && direction !== 'SHORT') throw fail(400, 'DIRECTION', 'Select a direction.');
  function price(field: string) {
    const value = body[field];
    const format = new RegExp('^\\d{1,12}(?:\\.\\d{1,' + precision[symbol] + '})?$');
    if (typeof value !== 'string' || !format.test(value.trim()) || units(value.trim()) === 0n) {
      throw fail(400, field, 'Enter a positive price with up to ' + precision[symbol] + ' decimal places.');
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
  const deadline = body.deadline ? readDeadline(body.deadline) : null;
  return { id, symbol, direction, entryLow, entryHigh, targetOne, targetTwo, stop, deadline } as const;
}

export function readDeadline(value: unknown) {
  const date = typeof value === 'string' && /Z$/.test(value) ? new Date(value) : new Date(NaN);
  if (!Number.isFinite(+date) || +date <= Date.now()) throw fail(400, 'deadline', 'Choose an entry deadline in the future.');
  return date;
}
