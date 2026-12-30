const formula = /\\\(([^\n]+?)\\\)|\\\[([^\n]+?)\\\]|\$\$([^$\n]+?)\$\$/g;
const formulaCommand = /\\(?:frac|times|div|cdot|sqrt|begin|end|text|left|right)\b|\\[()[\]]|\$\$/u;
const entities: Record<string, string> = { nbsp: '\u00a0', times: '×', divide: '÷', minus: '−', amp: '&', ndash: '–' };

export function readableDigits(value: number, standard = 2) {
  const magnitude = Math.abs(value);
  return magnitude > 0 && magnitude < .1 ? Math.min(20, Math.max(standard, 1 - Math.floor(Math.log10(magnitude)))) : standard;
}

export function formatMarketPrice(value: number, asset: string, locale: string) {
  const tickDigits = asset === 'DOGE' ? 5 : asset === 'XRP' || asset === 'ADA' ? 4 : 2;
  return new Intl.NumberFormat(locale, { maximumFractionDigits: readableDigits(value, tickDigits) }).format(value);
}

export function formatPriceMove(change: number, locale: string) {
  return new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: readableDigits(change * 100),
    signDisplay: 'exceptZero' }).format(change);
}

export function formatCopilotProse(text: string) {
  let fence: string | undefined;
  return text.split('\n').map(line => {
    const marker = /^\s*(\x60{3,}|~{3,})/.exec(line)?.[1]?.[0];
    if (marker) { fence = fence === marker ? undefined : fence ?? marker; return line; }
    if (fence) return line;
    return line.split(/(\x60[^\x60\n]*\x60)/g).map((part, index) => index % 2 ? part : part
      .replace(formula, (original, inline: string | undefined, block: string | undefined, dollars: string | undefined) => {
        const readable = (inline ?? block ?? dollars ?? '')
          .replace(/\\frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g, '($1) ÷ ($2)')
          .replace(/\\(?:times|cdot)\b/g, '×').replace(/\\div\b/g, '÷').replace(/\\%/g, '%').trim();
        return !readable || /[\\{}]/u.test(readable) ? original : readable;
      })
      .replace(/&(nbsp|times|divide|minus|amp|ndash);/g, (_match, name: string) => entities[name]!)).join('');
  }).join('\n');
}

export function hasUnsupportedFormula(text: string) {
  return formulaCommand.test(text.replace(/(\x60{3,}|~{3,})[^\n]*\n[\s\S]*?\n\1/g, '').replace(/\x60[^\x60\n]*\x60/g, ''));
}
