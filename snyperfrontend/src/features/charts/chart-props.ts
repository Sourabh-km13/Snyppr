import type { Candle, Interval, Market } from './market-domain';
import type { SetupTerms } from './setup-api';

export type MarketChartProps = {
  market: Market; bars?: Candle[]; tick?: Candle; terms?: SetupTerms & { tickSize?: string }; termsKey?: string;
  loading: boolean; error: boolean; onRetry: () => void; onLoadEarlier: () => void;
  interval: Interval; archiveEnd?: number; current?: number; change?: number; freshness: string; at?: number;
  onMarketChange?: (symbol: Market['symbol']) => void; onIntervalChange?: (interval: Interval) => void;
  /** Customer workspace displays the quote in its analysis rail; admin retains its chart quote. */
  quoteInRail?: boolean;
  /** In-page focus mode is owned by the customer chart workspace. */
  focusMode?: boolean;
  onToggleFocusMode?: (animate?: boolean) => void;
};
