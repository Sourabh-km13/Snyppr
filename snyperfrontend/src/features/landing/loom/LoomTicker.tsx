import { useEffect, useState } from 'react';
import { useReducedMotion } from '@/hooks/use-reduced-motion';

import { subscribeTicker } from '../../charts/binance-market-data';
import { spotMarkets, formatPrice, type Market } from '../../charts/market-domain';

type Quote = { price: number; change: number } | 'connecting' | 'stale';
const percent = new Intl.NumberFormat(undefined, {
  style: 'percent', signDisplay: 'exceptZero', minimumFractionDigits: 2, maximumFractionDigits: 2,
});

export function LoomTicker() {
  const reducedMotion = useReducedMotion();

  const [quotes, setQuotes] = useState<Partial<Record<Market['symbol'], Quote>>>({});
  useEffect(() => {
    const stops = spotMarkets.map(market => subscribeTicker(market, {
      state(status) {
        if (status !== 'live') setQuotes(current => ({ ...current, [market.symbol]: status }));
      },
      ticker(price, change) {
        setQuotes(current => ({ ...current, [market.symbol]: { price, change } }));
      },
    }));
    return () => stops.forEach(stop => stop());
  }, []);

  const renderQuotes = () => spotMarkets.map(market => {
    const quote = quotes[market.symbol];
    return <li key={market.symbol}>
      <strong>{market.coin}/USDT</strong>
      {typeof quote === 'object' ? <>
        <span>{formatPrice(quote.price, market)}</span>
        <span data-up={quote.change === 0 ? undefined : quote.change > 0}>{percent.format(quote.change / 100)}</span>
      </> : <span>{quote === 'stale' ? 'Unavailable' : 'Connecting…'}</span>}
    </li>;
  });

  return (
    <div className="loom-ticker" role="region" aria-label="Binance Spot prices and 24-hour changes">
      <div className="loom-ticker-window" data-static={reducedMotion} tabIndex={0}>
        <div className="loom-ticker-track">
          <ul>{renderQuotes()}</ul>
          <ul aria-hidden="true">{renderQuotes()}</ul>
        </div>
      </div>
    </div>
  );
}
