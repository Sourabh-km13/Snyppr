import assert from 'node:assert/strict';
import test from 'node:test';
import { markets } from '../src/features/charts/market-domain.ts';
import { calculatorIds, displayedReplyBlocks, replyPresentationSchema } from '../src/features/ai-copilot/chat/copilot-reply.ts';
import { displayPriceChange, exposureShares, formatCopilotMetric, formatCopilotNumber, formatExactCopilotNumber, marketDisplayCopy } from '../src/features/ai-copilot/chat/copilot-display.ts';

const chart = { kind: 'chart_navigation', title: 'Open Chart', symbol: 'ETHUSDT', language: 'hinglish' };
const source = { kind: 'source', title: 'Latest verified trade', source: 'Binance Spot' };

test('reply numbers shorten according to what the value represents', () => {
  assert.equal(formatCopilotMetric('63.428731', 'Simple RSI (14)'), '63.4');
  assert.equal(formatCopilotMetric('+1.593821%'), '+1.59%');
  assert.equal(formatCopilotMetric('0.442819×'), '0.44×');
  assert.equal(formatCopilotMetric('1.50000000'), '1.5');
  assert.equal(formatCopilotMetric('22457.7663 ETH', 'Trading volume'), `${new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 2 }).format(22457.7663)} ETH`);
  assert.equal(formatCopilotMetric('12567349.823 USDT', 'Liquidity'), `${new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 2 }).format(12567349.823)} USDT`);
  assert.equal(formatCopilotMetric('2.0000000001 USD'), new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol' }).format(2));
  assert.equal(formatCopilotMetric('0.431256–0.542347 USDT', 'Price range', 4), '0.4313–0.5423 USDT');
  assert.equal(formatCopilotMetric('1:55:32 AM UTC'), '1:55:32 AM UTC');
});

test('older market labels retain the market type and timestamp in the display', () => {
  assert.equal(marketDisplayCopy('ETH/USDT · Binance Spot · 11:00 UTC'), 'ETH/USDT · Spot · 11:00 UTC');
  assert.equal(marketDisplayCopy('Binance USDⓈ-M perpetual'), 'perpetual futures');
  assert.equal(marketDisplayCopy('Federal Reserve'), 'Federal Reserve');
});

test('reply formatting keeps small market prices and exact math available', () => {
  assert.equal(formatCopilotNumber(0.00000421), '0.0000042');
  assert.notEqual(formatCopilotNumber(0.00000000000015), '0');
  assert.equal(formatExactCopilotNumber(0.3333333333333333), '0.3333333333333333');
  assert.equal(displayPriceChange(-0.000014), 'Down 0.0014%');
  assert.equal(displayPriceChange(0), 'No change');
  assert.equal(exposureShares([{ value: '30%' }, { value: '70%' }]), 30);
  assert.equal(exposureShares([{ value: '30%' }, { value: '60%' }]), null);
});

test('all interactive calculators are allowlisted and invalid siblings preserve verified blocks', () => {
  for (const calculator of calculatorIds) assert.deepEqual(displayedReplyBlocks({ version: 1, blocks: [
    source, { kind: 'calculator', title: 'Explore a calculation', calculator },
  ] }).map(block => block.kind), ['source', 'calculator']);
  assert.deepEqual(displayedReplyBlocks({ version: 1, blocks: [
    { kind: 'calculator', title: 'Script', calculator: 'javascript:' }, source, { kind: 'future_component' },
  ] }), [source]);
  const funding = { kind: 'calculator', calculator: 'funding', title: 'Estimate funding', inputs: { side: 'short', notional: 2500, fundingPct: 0.01 } };
  assert.deepEqual(displayedReplyBlocks({ version: 1, blocks: [source, funding] }), [source, funding]);
  assert.deepEqual(displayedReplyBlocks({ version: 1, blocks: [source, { ...funding, inputs: { side: 'cross' } }] }), [source]);
  assert.deepEqual(displayedReplyBlocks({ version: 1, blocks: [source, { ...funding, inputs: { start: '2026-12-27T08:00:00Z' } }] }), [source]);
});

test('position replies isolate invalid blocks and require typed public references', () => {
  const position = { kind: 'position_insight', title: 'Position insight', asset: 'SOL', direction: 'short',
    entry: 145, entryCurrency: 'USD', reference: { source: 'Binance Spot', price: 130, asOf: '2026-12-27T08:00:00Z' } };
  const explorer = { kind: 'partial_exit', title: 'Partial exit explorer', asset: 'SOL', initialPercent: 75,
    currency: 'INR', quoteCurrency: 'USDT', quantity: 1, gross: 1380, sensitivity: -1 };
  assert.deepEqual(displayedReplyBlocks({ version: 1, blocks: [position, explorer] }), [position, explorer]);
  assert.deepEqual(displayedReplyBlocks({ version: 1, blocks: [
    { ...position, reference: { ...position.reference, source: 'Private setup' } },
    { ...explorer, initialPercent: 101 }, source,
  ] }), [source]);
});

test('analytical charts admit only ordered, finite observations and retain the other evidence', () => {
  const history = {
    kind: 'price_history', title: 'Closed-candle prices', source: 'Binance Spot', timeframe: '4h', currency: 'USDT',
    points: [
      { at: '2026-12-27T08:00:00Z', price: 1560 },
      { at: '2026-12-27T12:00:00Z', price: 1600 },
      { at: '2026-12-27T16:00:00Z', price: 1580 },
    ],
  };
  assert.deepEqual(displayedReplyBlocks({ version: 1, blocks: [history, source] }), [history, source]);
  assert.deepEqual(displayedReplyBlocks({ version: 1, blocks: [{ ...history, points: [...history.points].reverse() }, source] }), [source]);
  assert.deepEqual(displayedReplyBlocks({ version: 1, blocks: [{ ...history, points: [
    ...history.points.slice(0, 2), { ...history.points[2], price: Infinity },
  ] }, source] }), [source]);
});

test('chart navigation accepts every canonical market and coexists with reply evidence', () => {
  for (const { symbol } of markets) {
    const presentation = replyPresentationSchema.parse({ version: 1, blocks: [source, { ...chart, symbol }] });
    assert.deepEqual(presentation.blocks, [source, { ...chart, symbol }]);
  }
});

test('chart navigation rejects unsupported markets, display aliases and supplied destinations', () => {
  for (const block of [
    { ...chart, symbol: 'ETHINR' }, { ...chart, symbol: 'BINANCE:SPOT:ETHUSDT' },
    { ...chart, symbol: 'ethusdt' }, { ...chart, symbol: 'ETH/USDT' },
    { ...chart, url: '/dashboard?pair=ETHUSDT' }, { ...chart, setupId: 'setup-id' },
    { ...chart, language: 'invalid' },
  ]) {
    assert.equal(replyPresentationSchema.safeParse({ version: 1, blocks: [block] }).success, false);
  }
});

test('historical journal blocks remain parseable alongside their other reply evidence', () => {
  const journal = { kind: 'journal', title: 'Recorded decision', habit: 'paused' };
  const presentation = replyPresentationSchema.parse({ version: 1, blocks: [journal, source] });
  assert.deepEqual(presentation.blocks, [journal, source]);
});

test('calendar source accepts explicit supported display zones and legacy local-time rendering', () => {
  const event = { status: 'scheduled', date: '2026-12-27', time: '2026-12-27T14:30:00.000Z' };
  for (const details of [event, { ...event, timeZone: 'UTC' }, { ...event, timeZone: 'Asia/Kolkata' }]) {
    const block = { kind: 'source', title: 'CPI', source: 'Calendar', event: details };
    assert.equal(replyPresentationSchema.safeParse({ version: 1, blocks: [block] }).success, true);
  }
});
