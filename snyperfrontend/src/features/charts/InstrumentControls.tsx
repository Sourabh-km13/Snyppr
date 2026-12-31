import { memo, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Check, Search, Star, X } from 'lucide-react';
import { Button } from '@/components/workspace-ui/button';
import { useAuthStore } from '@/state/useAuthStore';
import { formatPrice, markets, marketVenue, type Market } from './market-domain';

type Symbol = Market['symbol'];
type Preferences = { favorites: Symbol[]; recent: Symbol[] };
const empty: Preferences = { favorites: [], recent: [] };

function validSymbols(value: unknown): Symbol[] {
  return Array.isArray(value) ? [...new Set(value.filter((symbol): symbol is Symbol => markets.some(m => m.symbol === symbol)))].slice(0, markets.length) : [];
}

function readPreferences(key: string): Preferences {
  try {
    const data = JSON.parse(localStorage.getItem(key) ?? 'null');
    return data ? { favorites: validSymbols(data.favorites), recent: validSymbols(data.recent) } : empty;
  } catch { return empty; }
}

/** A separate, visible pair-selection strip above the chart; no select/dropdown. */
export const InstrumentSelector = memo(function InstrumentSelector({ market, onSelect }: { market: Market; onSelect: (symbol: Symbol) => void }) {
  const userId = useAuthStore(state => state.currentUser?.id);
  const key = 'snyppr:instruments:v1:' + (userId ?? 'guest');
  const [stored, setStored] = useState(() => ({ key, prefs: readPreferences(key) }));
  const prefs = stored.key === key ? stored.prefs : empty;
  const [storageError, setStorageError] = useState(false);
  const [query, setQuery] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !dialog.current?.open) return;
      event.preventDefault(); event.stopPropagation(); dialog.current.close();
    };
    window.addEventListener('keydown', escape, true);
    return () => window.removeEventListener('keydown', escape, true);
  }, []);
  useLayoutEffect(() => {
    const row = strip.current;
    if (!row) return;
    const reveal = () => {
      const selected = row.querySelector<HTMLElement>('[aria-pressed="true"]');
      if (!selected || row.scrollWidth <= row.clientWidth) return;
      const bounds = row.getBoundingClientRect(), button = selected.getBoundingClientRect();
      if (button.left < bounds.left + 3) row.scrollLeft += button.left - bounds.left - 3;
      else if (button.right > bounds.right - 3) row.scrollLeft += button.right - bounds.right + 3;
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(row);
    return () => observer.disconnect();
  }, [market.symbol]);
  useEffect(() => {
    setStored(previous => {
      const data = previous.key === key ? previous.prefs : readPreferences(key);
      if (previous.key === key && data.recent[0] === market.symbol) return previous;
      return { key, prefs: { ...data, recent: [market.symbol, ...data.recent.filter(symbol => symbol !== market.symbol)].slice(0, 8) } };
    });
  }, [market.symbol, key]);
  useEffect(() => {
    if (stored.key !== key) return;
    try { localStorage.setItem(key, JSON.stringify(stored.prefs)); setStorageError(false); }
    catch { setStorageError(true); }
  }, [key, stored]);
  const matches = markets.filter(item => `${item.coin} ${item.name} ${item.symbol} ${item.coin}/USDT`.toLowerCase().includes(query.trim().toLowerCase()));
  const ordered = [...matches].sort((a, b) => {
    const rank = (item: Market) => prefs.favorites.includes(item.symbol) ? 0 : prefs.recent.includes(item.symbol) ? 1 : 2;
    return rank(a) - rank(b);
  });
  function choose(symbol: Symbol) {
    dialog.current?.close();
    if (symbol !== market.symbol) onSelect(symbol);
  }
  function toggleFavorite(symbol: Symbol) {
    setStored(previous => {
      const data = previous.key === key ? previous.prefs : readPreferences(key);
      return { key, prefs: { ...data, favorites: data.favorites.includes(symbol) ? data.favorites.filter(item => item !== symbol) : [...data.favorites, symbol] } };
    });
  }
  return <>
    <nav className="instrument-selector" aria-label="Market instruments">
      <div className="instrument-pairs" ref={strip}>
        {markets.map(item => <button key={item.symbol} type="button" className="instrument-pair" aria-label={item.name + ' / USDT'} aria-pressed={item.symbol === market.symbol} onClick={() => choose(item.symbol)}>
          <CoinMark market={item} /><span>{item.coin}</span>
          {prefs.favorites.includes(item.symbol) && <Star size={11} fill="currentColor" aria-hidden="true" />}
        </button>)}
      </div>
      <Button ref={trigger} type="button" variant="ghost" className="instrument-search" aria-label="Search and manage instruments" onClick={() => { setQuery(''); dialog.current?.showModal(); input.current?.focus(); }}>
        <Search size={16} aria-hidden="true" /><span>Search</span>
      </Button>
    </nav>
    <dialog ref={dialog} aria-labelledby={titleId} className="instrument-dialog" onClose={() => trigger.current?.focus({ preventScroll: true })}>
      <header><div><h2 id={titleId}>Choose a market</h2><p>Binance · USDT markets</p></div><Button type="button" size="icon" variant="ghost" aria-label="Close market search" onClick={() => dialog.current?.close()}><X size={18} aria-hidden="true" /></Button></header>
      <label className="instrument-search-field"><Search size={18} aria-hidden="true" /><span className="sr-only">Search coin name or symbol</span><input ref={input} type="search" name="market-search" autoComplete="off" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search by name or ticker" onKeyDown={event => { if (event.key === 'Enter' && ordered[0]) { event.preventDefault(); choose(ordered[0].symbol); } }} /></label>
      <div className="instrument-results">
        {ordered.map(item => <div key={item.symbol} className="instrument-result">
          <button type="button" className="instrument-result-pick" onClick={() => choose(item.symbol)} aria-label={`Select ${item.name} / USDT`}>
            <CoinMark market={item} /><span><strong>{item.coin}/USDT</strong><small>{item.name} · {marketVenue(item)}</small></span>{item.symbol === market.symbol && <Check size={17} aria-hidden="true" />}
          </button>
          <Button type="button" size="icon" variant="ghost" aria-label={(prefs.favorites.includes(item.symbol) ? 'Remove ' : 'Add ') + item.coin + ' favorite'} aria-pressed={prefs.favorites.includes(item.symbol)} className="instrument-favorite" onClick={() => toggleFavorite(item.symbol)}><Star size={17} fill={prefs.favorites.includes(item.symbol) ? 'currentColor' : 'none'} aria-hidden="true" /></Button>
        </div>)}
        {!ordered.length && <p className="instrument-empty" role="status">No supported pairs match that search.</p>}
      </div>
      {storageError && <p className="instrument-empty" role="status">Preferences are available for this visit only.</p>}
      <footer>Favorites and recent markets appear first.</footer>
    </dialog>
  </>;
});

export function CoinMark({ market }: { market: Market }) {
  if ('mark' in market) return <span className="instrument-coin-mark instrument-metal-mark" data-metal={market.coin} aria-hidden="true">{market.mark}</span>;
  // Vendored CC0 market icons; see public/coins/README.md for their source and licence.
  return <img className="instrument-coin-mark" alt="" aria-hidden="true" width={40} height={40} src={`${import.meta.env.BASE_URL}coins/${market.coin.toLowerCase()}.svg`} />;
}

const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

const RollingPrice = memo(function RollingPrice({ value }: { value: string }) {
  const chars = [...value];
  return (
    <span className="rolling-price">
      <span className="sr-only">{value}</span>
      <span className="rolling-price-visual" aria-hidden="true">
        {chars.map((char, index) => {
          const rightIndex = chars.length - 1 - index;
          const code = char.charCodeAt(0) - 48;
          if (code >= 0 && code <= 9) {
            return (
              <span key={`d-${rightIndex}`} className="rolling-digit-window">
                <span className="rolling-digit-spacer">0</span>
                <span className="rolling-digit-track" style={{ transform: `translate3d(0, -${code * 10}%, 0)` }}>
                  {DIGITS.map(digit => <span key={digit} className="rolling-digit">{digit}</span>)}
                </span>
              </span>
            );
          }
          return <span key={`s-${rightIndex}-${char}`} className="rolling-separator">{char}</span>;
        })}
      </span>
    </span>
  );
});

export function InstrumentQuote({ market, current, change, freshness, at, archiveEnd }: { market: Market; current?: number; change?: number; freshness: string; at?: number; archiveEnd?: number }) {
  const isLive = freshness === 'Live';
  const formattedPrice = current === undefined ? undefined : formatPrice(current, market);
  return <div className="chart-instrument" aria-label={`${market.name} market quote`}>
    <div className="chart-instrument-identity"><CoinMark market={market} /><div><h2>{market.coin}<span>/USDT</span></h2><p>{market.name} <span aria-hidden="true">·</span> {marketVenue(market)}</p></div></div>
    <div className="chart-instrument-price"><p aria-label="Market price">{formattedPrice === undefined && freshness === 'Connecting' ? <i className="quote-skeleton" aria-hidden="true" /> : formattedPrice === undefined ? '—' : <RollingPrice key={market.symbol} value={formattedPrice} />}</p><span data-rise={change === undefined ? undefined : change >= 0}>{change !== undefined ? new Intl.NumberFormat(undefined, { style: 'percent', signDisplay: 'exceptZero', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(change / 100) + ' · 24h' : archiveEnd !== undefined ? 'Historical candle close' : isLive ? 'Last price' : 'Last available price'}</span></div>
    <div className="chart-instrument-status"><span className="feed-state" data-live={isLive} role="status">{freshness}</span>{at !== undefined && archiveEnd === undefined && <small><time dateTime={new Date(at).toISOString()} title="Last market update (local time)">{new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(at)}</time></small>}</div>
  </div>;
}
