import type { UTCTimestamp } from 'lightweight-charts';
import { MOCK_TICKERS } from './fixtures';

export function sampleCandles(instrument: string, interval = '1h', count = 180) {
  const units: Record<string, number> = { m: 60, h: 3_600, d: 86_400, w: 604_800 };
  const duration = (Number.parseInt(interval, 10) || 1) * (units[interval.slice(-1)] ?? 3_600);
  const endingTime = Math.floor(Date.now() / 1_000 / duration) * duration;
  const price = MOCK_TICKERS.find((ticker) => ticker.symbol === instrument)?.price ?? 100;
  const phase = [...instrument + interval].reduce((sum, char) => sum + char.charCodeAt(0), 0);
  const wave = (index: number) => Math.sin(index * 0.13 + phase) * 0.034 + Math.sin(index * 1.07) * 0.007;
  const endingWave = wave(count);

  return Array.from({ length: count }, (_, index) => {
    const open = price * (1 + wave(index) - endingWave);
    const close = price * (1 + wave(index + 1) - endingWave);
    const wick = price * (0.001 + Math.abs(Math.cos(index * 0.71)) * 0.003);
    return {
      time: (endingTime - (count - 1 - index) * duration) as UTCTimestamp,
      open, high: Math.max(open, close) + wick, low: Math.min(open, close) - wick, close,
      volume: 150 + Math.round(Math.abs(Math.sin(index * 0.3)) * 600),
    };
  });
}
