import type { Interval, Market } from './market-domain';
import type { SetupTerms, WaitZone } from './setup-api';
import type { LevelFocus } from './setup-levels';

export type MarketChartProps = {
  market: Market; termsKey?: string;
  terms?: SetupTerms & { tickSize?: string; focus?: LevelFocus; trend?: { ema20: number; ema50: number } };
  waitZones?: readonly WaitZone[];
  onRetry: () => void;
  interval: Interval; archiveEnd?: number; current?: number; change?: number; freshness: string; at?: number;
  onMarketChange?: (symbol: Market['symbol']) => void; onIntervalChange?: (interval: Interval) => void;
  /** Customer workspace displays the quote in its analysis rail; admin retains its chart quote. */
  quoteInRail?: boolean;
  /** In-page focus mode is owned by the customer chart workspace. */
  focusMode?: boolean;
  onToggleFocusMode?: (animate?: boolean) => void;
};
