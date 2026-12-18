import type { Candle, Interval, Market } from './market-domain';
import type { SetupTerms, WaitZone } from './setup-api';
import type { LevelFocus } from './setup-levels';

export type MarketChartProps = {
  market: Market; bars?: Candle[]; tick?: Candle; termsKey?: string;
  terms?: SetupTerms & { tickSize?: string; focus?: LevelFocus; trend?: { ema20: number; ema50: number } };
  waitZones?: readonly WaitZone[];
  loading: boolean; error: boolean; onRetry: () => void; onLoadEarlier: () => void;
  interval: Interval; archiveEnd?: number; current?: number; change?: number; freshness: string; at?: number;
  onMarketChange?: (symbol: Market['symbol']) => void; onIntervalChange?: (interval: Interval) => void;
  /** Customer workspace displays the quote in its analysis rail; admin retains its chart quote. */
  quoteInRail?: boolean;
  /** In-page focus mode is owned by the customer chart workspace. */
  focusMode?: boolean;
  onToggleFocusMode?: (animate?: boolean) => void;
};
