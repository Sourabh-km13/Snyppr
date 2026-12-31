const decimals = Array.from({ length: 9 }, (_, maximumFractionDigits) => new Intl.NumberFormat(undefined, { maximumFractionDigits }));
const compact = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 2 });
const verySmall = new Intl.NumberFormat(undefined, { notation: 'scientific', maximumFractionDigits: 1 });
const exact = new Intl.NumberFormat(undefined, { maximumSignificantDigits: 21 });
const dollars = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol' });

export function marketDisplayCopy(text: string) {
  return text.replace(/\bBinance\s+USDⓈ-M\s+(?:perpetual\b|contract\b)/giu, 'perpetual futures')
    .replace(/\bBinance\s+(Spot|Futures)\b/giu, '$1')
    .replace(/\bpublic contract observations\. Account margin and realized or unrealized P&L depend on your own position\./i, 'Public futures data. Your result depends on your own position.');
}

export function formatCopilotNumber(value: number, options: { digits?: number; compact?: boolean } = {}) {
  const magnitude = Math.abs(value);
  if (options.compact && magnitude >= 1_000) return compact.format(value);
  if (magnitude > 0 && magnitude < 0.000001) return verySmall.format(value);
  const digits = options.digits ?? 2;
  const precision = magnitude >= 0.1 || magnitude === 0 ? digits : Math.max(digits, 1 - Math.floor(Math.log10(magnitude)));
  const formatter = decimals[Math.min(8, precision)]!;
  return formatter.format(Object.is(value, -0) ? 0 : value);
}

export function formatExactCopilotNumber(value: number) {
  return exact.format(value);
}

const numericToken = '[+−-]?(?:\\d{1,3}(?:,\\d{2,3})+|\\d+)(?:\\.\\d+)?';
const marketValue = new RegExp(String.raw`^(${numericToken})(?:[–](${numericToken}))?( ?(?:%|×|[A-Z]{2,6}|quote currency|base units))?( \([^\n]+ UTC\))?$`, 'u');

export function formatCopilotMetric(value: string, label = '', priceDigits?: number) {
  const parts = marketValue.exec(value);
  if (!parts) return value;
  const [, start, end, unit = '', timestamp = ''] = parts;
  const currency = unit.trim();
  const volume = /^[A-Z]+$/u.test(currency) && /volume|open interest|liquidity|वॉल्यूम|ओपन इंटरेस्ट/i.test(label);
  const indicator = !currency && /\b(?:RSI|ADX)\b/i.test(label);
  const marketPrice = currency === 'USDT' || (!currency && /\bentry\b|एंट्री/i.test(label));
  const display = (token: string) => {
    const amount = Number(token.replaceAll(',', '').replace('−', '-'));
    const sign = token.startsWith('+') ? '+' : '';
    if (!Number.isFinite(amount)) return token;
    if (currency === 'USD' && !volume && (Math.abs(amount) >= .01 || amount === 0)) return `${sign}${dollars.format(amount)}`;
    return `${sign}${formatCopilotNumber(amount, { digits: indicator ? 1 : marketPrice ? priceDigits : undefined, compact: volume })}`;
  };
  const formatted = display(start!);
  const displayUnit = formatted.includes('$') && currency === 'USD' ? '' : unit;
  return `${formatted}${end ? `–${display(end)}` : ''}${displayUnit}${timestamp}`;
}

export function displayPriceChange(change: number) {
  if (change === 0) return 'No change';
  return `${change > 0 ? 'Up' : 'Down'} ${formatCopilotNumber(Math.abs(change * 100))}%`;
}

export function exposureShares(items: { value?: string }[]) {
  if (items.length !== 2) return null;
  const [closed, open] = items.map(item => {
    const match = /^(\d{1,3}(?:\.\d+)?)\s*%$/u.exec(item.value ?? '');
    return match ? Number(match[1]) : Number.NaN;
  });
  return closed! <= 100 && open! <= 100 && Math.abs(closed! + open! - 100) <= 0.011 ? closed! : null;
}
