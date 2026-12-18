import { lazy, memo, Suspense, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { CandlestickSeries, ColorType, CrosshairMode, HistogramSeries, LineSeries, LineStyle, createChart, type IPrimitivePaneView, type UTCTimestamp } from 'lightweight-charts';
import { ChevronDown, ChevronLeft, ChevronRight, Crosshair, Eraser, Maximize, Minimize, Minus, Plus, Settings2 } from 'lucide-react';
import { Button } from '@/components/workspace-ui/button';
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuTrigger } from '@/components/workspace-ui/dropdown-menu';
import { useAuthStore } from '@/state/useAuthStore';
import { useUIStore } from '@/state/useUIStore';
import { formatPrice, intervals, type Interval, type Market, type Candle as DomainCandle } from './market';
import { setupPricePrecision } from './setup-api';
import type { MarketChartProps } from './chart-props';
import { InstrumentQuote, InstrumentSelector } from './InstrumentControls';
import { afterChartStartupFailure } from './gocharting-startup';
import { loadGoChartingDemo } from './gocharting-loader';
import { setupLevelColor, setupLevelPalette, setupLevels, waitZoneColors } from './setup-levels';
import { ChartSkeleton } from './ChartLoading';

type Candle = Omit<DomainCandle, 'time'> & { time: UTCTimestamp };

// The publicly documented demo SDK is a local evaluation provider, never a production bundle.
const LocalGoCharting = import.meta.env.DEV ? lazy(() => import('./GoChartingChart')) : null;

export const MarketChart = memo(function MarketChart(props: MarketChartProps) {
  const workspace = useRef<HTMLDivElement>(null);
  const [focusMode, setFocusMode] = useState(false);
  const previousFocusMode = useRef(false);
  const animateFocusChange = useRef(false);
  const restoreFocus = useRef(false);
  const toggleFocusMode = useCallback((animate = false) => {
    animateFocusChange.current = animate;
    setFocusMode(value => !value);
  }, []);
  useEffect(() => {
    if (!focusMode) return;
    const exit = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const target = event.target instanceof Element ? event.target : null;
      // The native SDK can consume Escape in its drawing-tool handlers. Let
      // visible menus/dialogs and editable fields handle it first, but always
      // allow Escape from the app's own focus-mode toggle.
      if (!target?.closest('[data-chart-focus-toggle]')) {
        if (target?.closest('input, textarea, [contenteditable="true"]')) return;
        if ([...document.querySelectorAll('dialog[open], [role="dialog"], [role="menu"]')].some(item => item.getClientRects().length > 0 && getComputedStyle(item).visibility !== 'hidden' && getComputedStyle(item).opacity !== '0' && !item.closest('[aria-hidden="true"]'))) return;
      }
      event.preventDefault();
      event.stopPropagation();
      animateFocusChange.current = false;
      restoreFocus.current = true;
      setFocusMode(false);
    };
    window.addEventListener('keydown', exit, true);
    return () => window.removeEventListener('keydown', exit, true);
  }, [focusMode]);
  useLayoutEffect(() => {
    if (previousFocusMode.current === focusMode) return;
    previousFocusMode.current = focusMode;
    const root = workspace.current;
    if (restoreFocus.current) {
      restoreFocus.current = false;
      root?.querySelector<HTMLButtonElement>('[data-chart-focus-toggle]')?.focus({ preventScroll: true });
    }
    if (!animateFocusChange.current || window.matchMedia('(prefers-reduced-motion: reduce)').matches || !root) return;
    // Resize the plot once at its final dimensions; only lightweight chrome moves.
    const shell = root.closest('.charts-shell');
    // Do not transform the header itself: its fixed mobile navigation must
    // remain anchored to the viewport throughout the return transition.
    const elements = [root.querySelector('.instrument-selector'), ...(!focusMode && shell ? [shell.querySelector('.workspace-brand'), shell.querySelector('.workspace-topbar-actions'), shell.querySelector('.analysis-rail')] : [])];
    const animations = elements.flatMap(element => element ? [element.animate([{ opacity: .84, transform: 'translateY(-3px)' }, { opacity: 1, transform: 'translateY(0)' }], { duration: 160, easing: 'cubic-bezier(.23,1,.32,1)' })] : []);
    return () => animations.forEach(animation => animation.cancel());
  }, [focusMode]);
  const focusProps = useMemo(() => props.quoteInRail ? { focusMode, onToggleFocusMode: toggleFocusMode } : {}, [props.quoteInRail, focusMode, toggleFocusMode]);
  const [startup, setStartup] = useState({ attempt: 0, error: '' });
  const onFailure = useCallback((message: string) => setStartup(previous => afterChartStartupFailure(previous, message)), []);
  const demoAllowed = import.meta.env.DEV && ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname) && import.meta.env.VITE_GOCHARTING_DEMO !== 'false';
  const usingGoCharting = Boolean(demoAllowed && LocalGoCharting && !startup.error);
  useEffect(() => {
    if (usingGoCharting) void loadGoChartingDemo().catch(() => undefined);
  }, [usingGoCharting]);
  const bars = useMemo(() => usingGoCharting ? undefined : props.bars?.map(bar => ({ ...bar, time: bar.time as UTCTimestamp })), [usingGoCharting, props.bars]);
  const tick = useMemo(() => usingGoCharting || !props.tick ? undefined : { ...props.tick, time: props.tick.time as UTCTimestamp }, [usingGoCharting, props.tick]);
  const chartProps = useMemo(() => (props.quoteInRail && usingGoCharting
    ? {
        market: props.market,
        interval: props.interval,
        archiveEnd: props.archiveEnd,
        terms: props.terms,
        termsKey: props.termsKey,
        waitZones: props.waitZones,
        freshness: '',
        loading: false,
        error: false,
        onMarketChange: props.onMarketChange,
        onIntervalChange: props.onIntervalChange,
        onRetry: props.onRetry,
        onLoadEarlier: props.onLoadEarlier,
        quoteInRail: props.quoteInRail,
      }
    : props), [props, usingGoCharting]);
  return <div ref={workspace} className={`chart-workspace${props.quoteInRail ? ' chart-workspace-focused' : ''}`} data-focus-mode={props.quoteInRail && focusMode ? 'true' : undefined}>
    {props.onMarketChange && <InstrumentSelector market={props.market} onSelect={props.onMarketChange} />}
    {usingGoCharting && LocalGoCharting ? <Suspense fallback={<ChartSkeleton frame label="Loading chart workspace…" />}>
      <LocalGoCharting key={startup.attempt} {...chartProps} {...focusProps} fullscreenRoot={workspace} onFailure={onFailure} recovering={startup.attempt > 0} />
    </Suspense> : <>
      {demoAllowed && startup.error && <div className="chart-notice chart-fallback-notice" role="status"><div><strong>GoCharting could not start after automatic retries</strong><p>{startup.error} The existing chart remains available.</p></div><Button variant="outline" onClick={() => setStartup({ attempt: 0, error: '' })}>Retry GoCharting</Button></div>}
      <LegacyMarketChart {...props} {...focusProps} bars={bars} tick={tick} />
    </>}
  </div>;
});

function createSurface(host: HTMLDivElement) {
  const chart = createChart(host, {
    autoSize: true,
    layout: { fontFamily: getComputedStyle(host).fontFamily, fontSize: 11, attributionLogo: false },
    handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
    handleScale: { mouseWheel: true, pinch: true, axisPressedMouseMove: { time: true, price: true }, axisDoubleClickReset: { time: true, price: true } },
    kineticScroll: { mouse: false, touch: true },
    crosshair: { mode: CrosshairMode.Normal },
    rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.12, bottom: 0.22 } },
    timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false, rightOffset: 6 },
    localization: { locale: navigator.language },
  });
  const candles = chart.addSeries(CandlestickSeries, { priceLineVisible: false, borderVisible: false });
  const volume = chart.addSeries(HistogramSeries, { priceScaleId: '', priceLineVisible: false, lastValueVisible: false, priceFormat: { type: 'volume' } });
  volume.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0.02 } });
  const study = chart.addSeries(LineSeries, { color: '#a284e5', lineWidth: 1, priceLineVisible: false, lastValueVisible: false, visible: false });
  return { chart, candles, volume, study };
}

const volumeBar = (bar: Candle) => ({ time: bar.time, value: bar.volume, color: bar.close >= bar.open ? '#27977765' : '#dc63756b' });
const calculateEma = (bars: Candle[], period: number) => {
  let ema = bars[0]?.close ?? 0;
  return bars.map(bar => {
    ema += (bar.close - ema) * (2 / (period + 1));
    return { time: bar.time, value: ema };
  });
};

type TrendPoint = { time: UTCTimestamp; price: number };
type Trend = [TrendPoint, TrendPoint];

type ChartData = {
  market: Market; bars?: Candle[]; tick?: Candle; terms?: MarketChartProps['terms']; termsKey?: string;
  waitZones?: MarketChartProps['waitZones'];
  loading: boolean; error: boolean; onRetry: () => void; onLoadEarlier: () => void;
};

type Props = ChartData & {
  interval: Interval; archiveEnd?: number; current?: number; change?: number; freshness: string; at?: number;
  onMarketChange?: (symbol: Market['symbol']) => void; onIntervalChange?: (interval: Interval) => void;
  quoteInRail?: boolean;
  focusMode?: boolean;
  onToggleFocusMode?: (animate?: boolean) => void;
};

function LegacyMarketChart({ interval, archiveEnd, current, change, freshness, at, onMarketChange: _onMarketChange, onIntervalChange, quoteInRail, focusMode, onToggleFocusMode, ...data }: Props) {
  const { market } = data;
  const container = useRef<HTMLElement>(null);
  const fullscreenButton = useRef<HTMLButtonElement>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [fullError, setFullError] = useState(false);
  const [volumeVisible, setVolumeVisible] = useState(true);
  const [studyVisible, setStudyVisible] = useState(false);
  const [emaPeriod, setEmaPeriod] = useState(20);
  useEffect(() => {
    const changed = () => {
      const active = document.fullscreenElement === container.current;
      setFullscreen(active);
      if (!active) fullscreenButton.current?.focus();
    };
    document.addEventListener('fullscreenchange', changed);
    return () => document.removeEventListener('fullscreenchange', changed);
  }, []);
  async function toggleFullscreen(animate: boolean) {
    if (onToggleFocusMode) { onToggleFocusMode(animate); return; }
    setFullError(false);
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await container.current?.requestFullscreen();
    } catch { setFullError(true); }
  }
  const portal = fullscreen ? container.current : undefined;
  const expanded = focusMode ?? fullscreen;
  return <section ref={container} aria-label={market.coin + ' to USDT market chart'} className="market-frame">
    <header className={`market-header${quoteInRail ? ' market-header-compact' : ''}`}>
      <div className="instrument-strip">
        {!quoteInRail && <InstrumentQuote market={market} current={current} change={change} freshness={freshness} at={at} archiveEnd={archiveEnd} />}
        {quoteInRail && <span className="legacy-symbol">{market.coin}/USDT</span>}
        {onIntervalChange ? <label className="interval-control">
          <span className="sr-only">Chart interval</span>
          <select value={interval} onChange={event => onIntervalChange(event.target.value as Interval)}>
            {intervals.map(item => <option key={item}>{item}</option>)}
          </select>
          <ChevronDown aria-hidden="true" size={12} />
        </label> : <span className="text-sm text-muted-foreground">{interval}</span>}
      </div>
      <div className="market-actions">
        <DropdownMenu modal={!fullscreen}>
          <DropdownMenuTrigger asChild><Button variant="ghost" className="min-h-9 pointer-coarse:min-h-11"><Settings2 aria-hidden="true" />Studies</Button></DropdownMenuTrigger>
          <DropdownMenuContent portalContainer={portal} align="end" className="min-w-40">
            <DropdownMenuCheckboxItem checked={volumeVisible} onCheckedChange={setVolumeVisible}>Volume</DropdownMenuCheckboxItem>
            <DropdownMenuCheckboxItem checked={studyVisible} onCheckedChange={setStudyVisible}>EMA ({emaPeriod})</DropdownMenuCheckboxItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <Button ref={fullscreenButton} data-chart-focus-toggle variant="ghost" size="icon" className="size-9 pointer-coarse:size-11" aria-label={expanded ? 'Exit chart focus mode' : 'Expand chart'} title={expanded ? 'Exit chart focus mode (Esc)' : 'Expand chart'} aria-pressed={expanded} onClick={event => void toggleFullscreen(event.detail > 0)}>
          {expanded ? <Minimize aria-hidden="true" /> : <Maximize aria-hidden="true" />}
        </Button>
      </div>
    </header>
    {fullError && <p role="status" className="px-4 text-sm">Full screen is unavailable in this browser.</p>}
    <ChartPlot key={market.symbol + interval + (archiveEnd ?? 'live')} {...data} volumeVisible={volumeVisible} studyVisible={studyVisible}
      emaPeriod={emaPeriod} setEmaPeriod={setEmaPeriod} freshness={freshness} />
  </section>;
}

type PlotProps = ChartData & {
  volumeVisible: boolean; studyVisible: boolean; emaPeriod: number; setEmaPeriod: (period: number) => void; freshness: string;
};

function ChartPlot({ market, bars, tick, terms, termsKey, waitZones, loading, error, onRetry, onLoadEarlier, volumeVisible, studyVisible, emaPeriod, setEmaPeriod, freshness }: PlotProps) {
  const host = useRef<HTMLDivElement>(null);
  const surface = useRef<ReturnType<typeof createSurface> | null>(null);
  const helpId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [settingsError, setSettingsError] = useState('');
  const userId = useAuthStore(state => state.currentUser?.id);
  const drawingKey = 'snypper:mark:' + userId + ':' + market.symbol;
  const trendKey = 'snypper:trend:' + userId + ':' + market.symbol;
  const chartFocus = useRef<HTMLDivElement>(null);
  const trendMode = useRef<'off' | 'start' | 'end'>('off');
  const trendStart = useRef<TrendPoint | null>(null);
  const [trendMessage, setTrendMessage] = useState('');
  const [trend, setTrend] = useState<Trend | null>(() => {
    try {
      const points: unknown = JSON.parse(localStorage.getItem(trendKey) ?? 'null');
      return Array.isArray(points) && points.length === 2 && points.every(point => Number.isFinite(point?.time) && Number.isFinite(point?.price) && point.price > 0) ? points as Trend : null;
    } catch { return null; }
  });
  const earlier = useRef(onLoadEarlier);
  earlier.current = onLoadEarlier;
  const emaValues = useRef<ReturnType<typeof calculateEma>>([]);
  const chartLegend = useRef<HTMLSpanElement>(null);
  const hasData = useRef(false);
  const mostRecent = useRef<Candle | undefined>(undefined);
  const bufferedBars = useRef<Candle[]>([]);
  const theme = useUIStore(state => state.theme);
  const pricePrecision = setupPricePrecision(terms?.tickSize, market.precision);
  const [drawing, setDrawing] = useState<number | undefined>(() => {
    try {
      const value = Number(localStorage.getItem(drawingKey));
      return Number.isFinite(value) && value > 0 ? value : undefined;
    } catch { return undefined; }
  });

  useEffect(() => {
    try {
      if (drawing === undefined) localStorage.removeItem(drawingKey);
      else localStorage.setItem(drawingKey, String(drawing));
    } catch { /* The personal level remains available for this visit. */ }
  }, [drawing, drawingKey]);
  function placeTrendPoint(point: TrendPoint) {
    if (trendMode.current === 'start') {
      trendStart.current = point;
      trendMode.current = 'end';
      setTrendMessage('Select the end point.');
    } else if (trendMode.current === 'end' && trendStart.current) {
      if (point.time === trendStart.current.time) { setTrendMessage('Choose a different candle for the end point.'); return; }
      setTrend([trendStart.current, point]);
      trendMode.current = 'off';
      trendStart.current = null;
      setTrendMessage('Trend line placed.');
    }
  }



  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const next = createSurface(el);
    surface.current = next;
    next.chart.timeScale().subscribeVisibleLogicalRangeChange(range => {
      if (range && range.from < 14 && hasData.current) earlier.current();
    });
    next.chart.subscribeClick(event => {
      if (trendMode.current === 'off' || !event.point || typeof event.time !== 'number') return;
      const price = next.candles.coordinateToPrice(event.point.y);
      if (price !== null && price > 0) placeTrendPoint({ time: event.time as UTCTimestamp, price });
    });
    next.chart.subscribeCrosshairMove(event => {
      const bar = event.seriesData.get(next.candles) as Candle | undefined;
      if (chartLegend.current) chartLegend.current.textContent = bar
        ? 'O ' + bar.open.toFixed(market.precision) + '  H ' + bar.high.toFixed(market.precision) + '  L ' + bar.low.toFixed(market.precision) + '  C ' + bar.close.toFixed(market.precision)
        : '';
    });
    return () => { next.chart.remove(); surface.current = null; hasData.current = false; };
  }, [market.precision]);

  useEffect(() => {
    const api = surface.current;
    if (!api) return;
    const tokens = getComputedStyle(host.current!);
    const color = (name: string) => tokens.getPropertyValue('--desk-' + name).trim();
    const grid = color('grid');
    const rise = color('up');
    const fall = color('down');
    api.chart.applyOptions({
      layout: { background: { type: ColorType.Solid, color: color('canvas') }, textColor: color('muted') },
      grid: { vertLines: { color: grid }, horzLines: { color: grid } },
    });
    api.candles.applyOptions({ upColor: rise, downColor: fall, wickUpColor: rise, wickDownColor: fall, priceFormat: { type: 'price', precision: pricePrecision, minMove: 10 ** -pricePrecision } });
  }, [pricePrecision, theme]);

  useEffect(() => {
    const api = surface.current;
    if (!api || !bars?.length) return;
    const range = hasData.current ? api.chart.timeScale().getVisibleRange() : null;
    const next = [...bars];
    const previousTick = mostRecent.current;
    if (previousTick && previousTick.time > next[next.length - 1]!.time) next.push(previousTick);
    bufferedBars.current = next;
    api.candles.setData(next);
    api.volume.setData(next.map(volumeBar));
    emaValues.current = calculateEma(next, emaPeriod);
    api.study.setData(emaValues.current);
    if (range) api.chart.timeScale().setVisibleRange(range);
    else {
      api.chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, next.length - 100), to: next.length + 6 });
      hasData.current = true;
    }
  }, [bars, emaPeriod]);

  useEffect(() => {
    const api = surface.current;
    const items = bufferedBars.current;
    const last = items.at(-1);
    if (!api || !tick || !last || tick.time < last.time) return;
    mostRecent.current = tick;
    if (tick.time === last.time) items[items.length - 1] = tick;
    else items.push(tick);
    api.candles.update(tick);
    api.volume.update(volumeBar(tick));
    const ema = emaValues.current;
    const same = ema.at(-1)?.time === tick.time;
    const baseline = (same ? ema.at(-2)?.value : ema.at(-1)?.value) ?? tick.close;
    const updated = { time: tick.time, value: baseline + (tick.close - baseline) * 2 / (emaPeriod + 1) };
    if (same) ema[ema.length - 1] = updated;
    else ema.push(updated);
    if (studyVisible) api.study.update(updated);
  }, [tick, studyVisible, bars, emaPeriod]);

  useEffect(() => {
    const api = surface.current;
    api?.volume.applyOptions({ visible: volumeVisible });
    api?.study.applyOptions({ visible: studyVisible });
    if (studyVisible) api?.study.setData(emaValues.current);
  }, [volumeVisible, studyVisible]);

  useEffect(() => {
    try {
      if (trend) localStorage.setItem(trendKey, JSON.stringify(trend));
      else localStorage.removeItem(trendKey);
    } catch { /* This drawing remains available for this visit. */ }
    const api = surface.current;
    if (!trend || !api) return;
    const view: IPrimitivePaneView = {
      renderer: () => ({
        draw(target) {
          const span = bufferedBars.current;
          const step = Number(span[1]?.time ?? 0) - Number(span[0]?.time ?? 0);
          if (span.length < 2 || !step) return;
          const anchor = Number(span[0]!.time);
          const coordinates = trend.map(point => ({
            x: api.chart.timeScale().timeToCoordinate((Math.floor((point.time - anchor) / step) * step + anchor) as UTCTimestamp),
            y: api.candles.priceToCoordinate(point.price),
          }));
          const [first, last] = coordinates;
          if (!first || !last || first.x === null || first.y === null || last.x === null || last.y === null) return;
          const [x1, y1, x2, y2] = [first.x, first.y, last.x, last.y];
          target.useMediaCoordinateSpace(({ context }) => {
            context.strokeStyle = theme === 'neo-dark' ? '#cfba98' : '#866431';
            context.lineWidth = 1.5;
            context.beginPath();
            context.moveTo(x1, y1);
            context.lineTo(x2, y2);
            context.stroke();
          });
        },
      }),
    };
    const primitive = { paneViews: () => [view] };
    api.candles.attachPrimitive(primitive);
    return () => { if (surface.current === api) api.candles.detachPrimitive(primitive); };
  }, [trend, trendKey, theme, bars]);

  const { entryLow, entryHigh, stop, targetOne, targetTwo, tickSize: setupTick, focus: levelFocus, trend: setupTrend } = terms ?? {};
  useEffect(() => {
    const api = surface.current;
    if (!api) return;
    const palette = setupLevelPalette[theme];
    const levels = setupLevels({ entryLow: entryLow ?? '', entryHigh: entryHigh ?? '', targetOne: targetOne ?? '', targetTwo: targetTwo ?? '', stop: stop ?? '' }, levelFocus, setupTrend);
    const zones = waitZones?.map(zone => ({ low: Number(zone.low), high: Number(zone.high), name: zone.name,
      ink: waitZoneColors[theme][zone.color] })) ?? [];
    if (!levels.length && !zones.length) return;
    const lines = levels.map(mark => api.candles.createPriceLine({
      price: mark.price, color: setupLevelColor(palette, mark), lineWidth: mark.width,
      lineStyle: { solid: LineStyle.Solid, dashed: LineStyle.Dashed, dotted: LineStyle.Dotted }[mark.style],
    }));
    for (const zone of zones) {
      for (const price of [zone.low, zone.high]) {
        lines.push(api.candles.createPriceLine({ price, color: zone.ink, lineWidth: 1, lineStyle: LineStyle.Solid }));
      }
    }
    const lowPrice = Number(entryLow), highPrice = Number(entryHigh);
    const chartBand: IPrimitivePaneView = {
      zOrder: () => 'bottom',
      renderer: () => ({
        draw(target) {
          target.useMediaCoordinateSpace(({ context, mediaSize }) => {
            for (const zone of zones) {
              const low = api.candles.priceToCoordinate(zone.low);
              const high = api.candles.priceToCoordinate(zone.high);
              if (low === null || high === null) continue;
              context.fillStyle = zone.ink + '22';
              context.fillRect(0, Math.min(low, high), mediaSize.width, Math.abs(low - high));
            }
            if (!(lowPrice > 0 && highPrice > 0)) return;
            const low = api.candles.priceToCoordinate(lowPrice);
            const high = api.candles.priceToCoordinate(highPrice);
            if (low === null || high === null) return;
            context.fillStyle = levelFocus === 'entry' ? palette.entry + '44' : palette.entryFill;
            context.fillRect(0, Math.min(low, high), mediaSize.width, Math.abs(low - high));
            if (levelFocus === 'stop') {
              const boundary = api.candles.priceToCoordinate(Number(stop));
              if (boundary === null) return;
              const edge = Number(stop) < lowPrice ? low : high;
              context.fillStyle = palette.stop + '22';
              context.fillRect(0, Math.min(edge, boundary), mediaSize.width, Math.abs(edge - boundary));
            }
          });
        },
      }),
    };
    const precision = setupPricePrecision(setupTick, market.precision);
    const labels: { price: number; color: string; text: string }[] = levels.filter(mark => mark.label).map(mark => ({
      price: mark.price, color: setupLevelColor(palette, mark), text: mark.kind === 'entry' ? mark.label : mark.label + ' · ' + formatPrice(mark.price, { precision }),
    }));
    labels.push(...zones.map(zone => ({ price: zone.high, color: zone.ink, text: zone.name })));
    labels.sort((a, b) => a.price - b.price);
    const chartLabels: IPrimitivePaneView = {
      zOrder: () => 'top',
      renderer: () => ({
        draw(target) {
          target.useMediaCoordinateSpace(({ context, mediaSize }) => {
            context.font = '700 13px "IBM Plex Sans", system-ui, sans-serif';
            context.textAlign = 'right';
            context.textBaseline = 'bottom';
            let previousTop = mediaSize.height;
            for (const label of labels) {
              const y = api.candles.priceToCoordinate(label.price);
              if (y === null || y < 0 || y > mediaSize.height) continue;
              const bottom = Math.min(y - 4, previousTop - 2);
              if (bottom < 16) continue;
              const width = context.measureText(label.text).width;
              context.fillStyle = theme === 'neo-dark' ? '#111114' : '#FFFFFF';
              context.fillRect(mediaSize.width - 18 - width, bottom - 16, 14 + width, 18);
              context.fillStyle = label.color;
              context.fillText(label.text, mediaSize.width - 11, bottom);
              previousTop = bottom - 16;
            }
          });
        },
      }),
    };
    const bandVisible = zones.length > 0 || (lowPrice > 0 && (highPrice > lowPrice || levelFocus === 'stop'));
    const prices = [...levels.map(mark => mark.price), ...zones.flatMap(zone => [zone.low, zone.high])];
    const priceRange = { minValue: Math.min(...prices), maxValue: Math.max(...prices) };
    const paneViews = bandVisible ? [chartBand, chartLabels] : [chartLabels];
    const primitive = { paneViews: () => paneViews, autoscaleInfo: () => ({ priceRange }) };
    api.candles.attachPrimitive(primitive);
    return () => {
      if (surface.current !== api) return;
      lines.forEach(line => api.candles.removePriceLine(line));
      api.candles.detachPrimitive(primitive);
    };
  }, [entryLow, entryHigh, stop, targetOne, targetTwo, setupTick, market.precision, termsKey, theme, levelFocus, setupTrend, waitZones]);

  useEffect(() => {
    const api = surface.current;
    if (!api || drawing === undefined) return;
    const line = api.candles.createPriceLine({ title: 'Personal level', price: drawing, color: '#8e7a59', lineWidth: 1, lineStyle: LineStyle.Dotted });
    return () => { if (surface.current === api) api.candles.removePriceLine(line); };
  }, [drawing]);

  const zoom = (factor: number) => {
    const scale = surface.current?.chart.timeScale();
    const range = scale?.getVisibleLogicalRange();
    if (range) scale?.setVisibleLogicalRange({ from: range.to - (range.to - range.from) * factor, to: range.to });
  };
  const pan = (fraction: number) => {
    const scale = surface.current?.chart.timeScale();
    const range = scale?.getVisibleLogicalRange();
    if (!range) return;
    const step = Math.max(1, Math.round((range.to - range.from) * Math.abs(fraction)));
    const offset = fraction < 0 ? -step : step;
    scale?.setVisibleLogicalRange({ from: range.from + offset, to: range.to + offset });
  };
  const reset = () => {
    const api = surface.current;
    api?.chart.priceScale('right').setAutoScale(true);
    api?.chart.timeScale().fitContent();
  };
  const keys = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.ctrlKey || event.metaKey || event.altKey || !hasData.current) return;
    if (event.key === 'Enter' && trendMode.current !== 'off') {
      const range = surface.current?.chart.timeScale().getVisibleLogicalRange();
      const bar = range && bufferedBars.current[Math.max(0, Math.min(bufferedBars.current.length - 1, Math.floor((range.to + range.from) / 2)))];
      if (bar) placeTrendPoint({ time: bar.time, price: bar.close });
      event.preventDefault();
      return;
    }
    if (event.key === 'Escape' && trendMode.current !== 'off') {
      trendMode.current = 'off';
      trendStart.current = null;
      setTrendMessage('Drawing cancelled.');
      event.preventDefault();
      return;
    }
    const actions: Record<string, () => void> = {
      ArrowLeft: () => pan(event.shiftKey ? -.8 : -.12),
      ArrowRight: () => pan(event.shiftKey ? .8 : .12),
      ArrowUp: () => zoom(.8), '+': () => zoom(.8), '=': () => zoom(.8),
      ArrowDown: () => zoom(1.25), '-': () => zoom(1.25),
      Home: reset, End: () => surface.current?.chart.timeScale().scrollToPosition(0, false),
    };
    const action = actions[event.key];
    if (action) { event.preventDefault(); action(); }
  };
  return (
    <>
      <div data-chart-area className="relative">
        <div ref={chartFocus} tabIndex={0} role="region" aria-label="Interactive price chart" aria-describedby={helpId} onKeyDown={keys}
          className="absolute inset-0 rounded-sm focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--desk-purple)]">
        <div ref={host} className="absolute inset-0" aria-hidden="true" />
        </div>
        <span ref={chartLegend} aria-hidden="true" className="pointer-events-none absolute start-3 top-2 max-w-[85%] bg-popover/85 px-1 text-[10px] whitespace-pre-wrap tabular-nums text-muted-foreground" />
        {loading && !bars && <ChartSkeleton label="Loading candle history…" />}
        {error && !bars && <div role="status" className="absolute inset-0 grid place-items-center bg-popover/90 px-5 text-center">
          <div className="space-y-3 text-sm text-muted-foreground"><p>Binance candle history is unavailable.</p><Button variant="outline" onClick={onRetry}>Retry chart</Button></div>
        </div>}
      </div>
      <div className="plot-toolbar">
        <span className="feed-state" role="status" data-live={freshness === 'Live'}>{freshness} · UTC</span>
        <div className="plot-navigation">
          <Button variant="ghost" size="icon" onClick={() => pan(-.2)} aria-label="Pan chart left"><ChevronLeft aria-hidden="true" /></Button>
          <Button variant="ghost" size="icon" onClick={() => pan(.2)} aria-label="Pan chart right"><ChevronRight aria-hidden="true" /></Button>
          <Button variant="ghost" size="icon" aria-label="Zoom out" onClick={() => zoom(1.25)}><Minus aria-hidden="true" /></Button>
          <Button variant="ghost" size="icon" aria-label="Zoom in" onClick={() => zoom(.8)}><Plus aria-hidden="true" /></Button>
        <Button variant="ghost" className="min-h-11" onClick={reset}>Fit</Button>
        <Button variant="ghost" className="min-h-11" onClick={() => surface.current?.chart.timeScale().scrollToPosition(0, false)}>Latest</Button>
        </div>
        <div className="plot-drawings">
        <Button variant="ghost" className="min-h-11" disabled={!trend && drawing === undefined && trendMode.current === 'off'} onClick={() => {
          trendMode.current = 'off'; trendStart.current = null;
          setTrend(null); setDrawing(undefined); setTrendMessage('Personal drawings erased.');
        }} title="Erase all personal drawings"><Eraser size={16} aria-hidden="true" /> Erase drawings</Button>
        <Button variant="ghost" className="min-h-11" disabled={!bars?.length} onClick={() => {
          if (trend) { setTrend(null); setTrendMessage('Trend line cleared.'); return; }
          trendMode.current = 'start';
          trendStart.current = null;
          setTrendMessage('Select the start point, or press Enter to use the center candle.');
          chartFocus.current?.focus();
        }}>{trend ? 'Clear trend' : 'Trend line'}</Button>
        <Button variant="ghost" className="min-h-11" onClick={() => { setSettingsError(''); dialog.current?.showModal(); }}><Settings2 size={14} aria-hidden="true" /> Tools</Button>
        <Button variant="ghost" className="min-h-11" onClick={() => setDrawing(drawing === undefined ? bufferedBars.current.at(-1)?.close : undefined)} disabled={!bars?.length}>
          <Crosshair size={14} aria-hidden="true" /> {drawing === undefined ? 'Mark price' : 'Clear mark'}
        </Button>
        </div>
      </div>
      {trendMessage && <p role="status" className="px-3 pt-1 text-xs text-muted-foreground">{trendMessage}</p>}
      <a className="self-start px-3 py-1.5 text-[10px] text-muted-foreground hover:underline" href="https://www.tradingview.com/" target="_blank" rel="noreferrer">TradingView Lightweight Charts™ · Copyright © 2025 TradingView, Inc.</a>
      <p id={helpId} className="sr-only">Left and Right arrows pan. Shift plus an arrow pans farther. Plus and Minus zoom. Home fits history and End returns to the newest candle.</p>
      <dialog ref={dialog} aria-labelledby={helpId + '-title'} className="fixed inset-0 m-auto max-h-[85dvh] w-[min(92vw,24rem)] overflow-y-auto overscroll-contain rounded-xl border border-border bg-popover p-4 text-popover-foreground shadow-lg backdrop:bg-black/45">
        <form noValidate className="space-y-3" onSubmit={event => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          const level = String(data.get('level') ?? '').trim();
          const period = Number(data.get('period'));
          if (!Number.isInteger(period) || period < 2 || period > 100) { setSettingsError('EMA period must be between 2 and 100.'); (event.currentTarget.elements.namedItem('period') as HTMLElement)?.focus(); return; }
          if (level && (!Number.isFinite(Number(level)) || Number(level) <= 0)) { setSettingsError('Enter a positive price for your level.'); (event.currentTarget.elements.namedItem('level') as HTMLElement)?.focus(); return; }
          setEmaPeriod(period);
          setDrawing(level ? Number(level) : undefined);
          dialog.current?.close();
        }}>
          <h2 id={helpId + '-title'} className="text-base font-semibold">Chart tools</h2>
          <label className="block text-sm">EMA period<input key={'ema' + emaPeriod} name="period" inputMode="numeric" autoComplete="off" defaultValue={emaPeriod} className="mt-1 block h-11 w-full rounded-md border border-border px-3" /></label>
          <label className="block text-sm">Personal price level<input key={'level' + drawing} name="level" inputMode="decimal" autoComplete="off" defaultValue={drawing} className="mt-1 block h-11 w-full rounded-md border border-border px-3" /></label>
          {settingsError && <p role="status" className="text-sm text-[var(--desk-down)]">{settingsError}</p>}
          <p className="text-xs leading-relaxed text-muted-foreground">Use ← and → to pan, + and − to zoom, Home to fit, and End for the latest candle.</p>
          <div className="flex justify-end gap-2"><Button type="button" variant="outline" className="min-h-11" onClick={() => dialog.current?.close()}>Cancel</Button><Button type="submit" className="min-h-11">Save tools</Button></div>
        </form>
      </dialog>
    </>
  );
}
