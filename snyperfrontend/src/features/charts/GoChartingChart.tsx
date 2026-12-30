import { memo, useEffect, useId, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Eraser, Maximize, Minimize } from 'lucide-react';
import { Button } from '@/components/workspace-ui/button';
import { useAuthStore } from '@/state/useAuthStore';
import { useUIStore } from '@/state/useUIStore';
import type { MarketChartProps } from './chart-props';
import { setupPricePrecision } from './setup-api';
import { InstrumentQuote } from './InstrumentControls';
import { createGoChartingDatafeed } from './gocharting-datafeed';
import { loadGoCharting, subscribeToEvent, type GoChartingConfig, type GoChartingWidget, type ShapeInput } from './gocharting-loader';
import { setupDrawingPane, syncSetupDrawings } from './gocharting-setup-drawings';
import { chartDisplayTimeZone, persistErasedDrawings, personalDrawingState, preferenceKey, readChartLayout, readPreference, restorePersonalDrawings, validateLineTools, writeChartLayout, writePreference } from './gocharting-persistence';
import { createChartStartup } from './gocharting-startup';
import { chartThemeOptions, chartToolbarFits } from './chart-workspace-policy';
import { findMarket, formatPrice, resolveInterval, sdkInterval, sdkSymbol, type Market } from './market-domain';
import { setupLevelColor, setupLevelPalette, setupLevels, waitZoneColors } from './setup-levels';
import { ChartSkeleton } from './ChartLoading';

type Props = MarketChartProps & { sdkConfig: GoChartingConfig; onFailure: (message: string) => void; fullscreenRoot: RefObject<HTMLDivElement | null>; recovering: boolean };
function primaryChart(widget: GoChartingWidget) { return widget.chart(0) ?? widget.activeChart(); }

function syncWebsiteTheme(widget: GoChartingWidget, theme: 'neo-dark' | 'neo-light') {
  const options = chartThemeOptions(theme);
  widget.setTheme(options.theme);
  widget.applyOverrides?.({ appearance: { background: { backgroundColor: options.themeColor } } });
}

/** SDK lifecycle and data use the public API; a scoped adapter replaces only the theme and focus controls. */
const GoChartingChart = memo(function GoChartingChart(props: Props) {
  const { market, interval, archiveEnd, terms, termsKey, waitZones, fullscreenRoot } = props;
  const { scriptUrl, licenseKey } = props.sdkConfig;
  const theme = useUIStore(state => state.theme);
  const userId = useAuthStore(state => state.currentUser?.id);
  const mode = props.onIntervalChange ? 'chart' : 'admin';
  const host = useRef<HTMLDivElement>(null);
  const hostId = 'gocharting-' + useId().replace(/[^a-z0-9_-]/gi, '');
  const latest = useRef(props); latest.current = props;
  const latestTheme = useRef(theme); latestTheme.current = theme;
  const widgetRef = useRef<GoChartingWidget | null>(null);
  const updateRef = useRef<(() => void) | null>(null);
  const applyOverlaysRef = useRef<(() => void) | null>(null);
  const eraseRef = useRef<(() => void) | null>(null);
  const appliedThemeRef = useRef(theme);
  const lastSyncPropsRef = useRef('');
  const fullscreenButton = useRef<HTMLButtonElement>(null);
  const [toolbarMount, setToolbarMount] = useState<HTMLElement | null>(null);
  const [ready, setReady] = useState(false);
  const [loadedContext, setLoadedContext] = useState('');
  const [historyError, setHistoryError] = useState('');
  const [status, setStatus] = useState('');
  const [fullscreen, setFullscreen] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const changed = () => {
      const active = document.fullscreenElement === fullscreenRoot.current;
      setFullscreen(active);
      if (!active && document.activeElement === document.body) fullscreenButton.current?.focus();
    };
    document.addEventListener('fullscreenchange', changed);
    return () => document.removeEventListener('fullscreenchange', changed);
  }, [fullscreenRoot]);

  useEffect(() => {
    let disposed = false, initialized = false, failed = false, syncGuard = false, restoring = false, updatingShapes = false;
    let widget: GoChartingWidget | undefined;
    let currentMarket: Market = latest.current.market;
    let currentKey = preferenceKey(userId, currentMarket, mode);
    let pendingRestore = true;
    const overlay = new Map<string, { id: string; signature: string }>();
    const allSystemIds = new Set<string>();
    let overlayWasRendered = false;
    let drawingTimer: ReturnType<typeof setTimeout> | undefined, intervalTimer: ReturnType<typeof setTimeout> | undefined, historyTimer: ReturnType<typeof setTimeout> | undefined, layoutTimer: ReturnType<typeof setTimeout> | undefined;
    let startup: ReturnType<typeof createChartStartup> | undefined;
    let startupError = '';
    let expectedInterval: MarketChartProps['interval'] | undefined;
    let subscriptions: (() => void)[] = [];
    let boundLayout: string | undefined;
    const datafeed = createGoChartingDatafeed({ archiveEnd, fixedInterval: mode === 'admin' ? '1h' : undefined, onHistoryError: message => { if (!disposed) setHistoryError(message); }, onHistoryLoaded: () => scheduleHistoryCheck() });
    setReady(false); setLoadedContext(''); setHistoryError(''); setStatus('');
    const tell = (message: string) => { if (!disposed) setStatus(message); };
    const getApi = () => widget ? primaryChart(widget) : undefined;

    const saveDrawings = () => {
      if (!widget || pendingRestore || restoring) return;
      try {
        const state = validateLineTools(getApi()?.getLineToolsState?.());
        if (state) writePreference(currentKey + ':drawings', personalDrawingState(state, allSystemIds));
      } catch { tell('Personal drawings are available for this visit only.'); }
    };

    const reconcileOverlays = (desired: ReadonlyMap<string, ShapeInput>) => {
      const api = getApi();
      if (!api || updatingShapes) return;
      updatingShapes = true;
      try {
        syncSetupDrawings(api, overlay, desired, allSystemIds);
      } catch (error) {
        tell(error instanceof Error ? error.message : 'Setup levels could not be updated.');
      } finally { updatingShapes = false; }
    };

    const applyOverlays = () => {
      if (disposed || !widget || restoring || pendingRestore) return;
      const current = latest.current;
      const api = getApi();
      if (!api || findMarket(api.symbol())?.symbol !== current.market.symbol) return;
      const palette = setupLevelPalette[latestTheme.current];
      const precision = setupPricePrecision(current.terms?.tickSize, current.market.precision);
      const desired = new Map<string, ShapeInput>();
      for (const mark of setupLevels(current.terms, current.terms?.focus, current.terms?.trend)) {
        const ink = setupLevelColor(palette, mark);
        const price = formatPrice(mark.price, { precision });
        desired.set(mark.key, {
          type: 'HORIZONTAL_LINE', name: 'Horizontal Line', chartId: setupDrawingPane, shape: { y: mark.price },
          appearance: {
            strokeStyle: ink, labelStyle: ink, lineWidth: mark.width,
            lineDash: { solid: 'Solid', dashed: 'Dash', dotted: 'Dot' }[mark.style],
            lock: true, edges: true,
            text: mark.kind === 'entry' ? mark.label : mark.label + ' · ' + price,
            fontSize: 13, fontWeight: 'bold', textPosition: 'Right', textYPosition: 'Top',
          },
        });
      }
      current.waitZones?.forEach((zone, index) => {
        const ink = waitZoneColors[latestTheme.current][zone.color];
        for (const edge of ['low', 'high'] as const) {
          desired.set(`wait:${index}:${edge}`, {
            type: 'HORIZONTAL_LINE', name: 'Horizontal Line', chartId: setupDrawingPane, shape: { y: Number(zone[edge]) },
            appearance: { strokeStyle: ink, labelStyle: ink, lineWidth: 1, lineDash: 'Solid', lock: true, edges: true,
              text: edge === 'high' ? zone.name : '', fontSize: 13, fontWeight: 'bold', textPosition: 'Right', textYPosition: 'Top' },
          });
        }
      });
      overlayWasRendered ||= desired.size > 0;
      reconcileOverlays(desired);
    };

    const restoreDrawings = () => {
      const api = getApi();
      if (!api || disposed || !pendingRestore || findMarket(api.symbol())?.symbol !== currentMarket.symbol) return;
      pendingRestore = false;
      updatingShapes = true;
      try { restorePersonalDrawings(api, currentKey, userId, currentMarket); }
      catch { tell('Saved personal drawings could not be restored.'); }
      finally { updatingShapes = false; }
      applyOverlays();
    };

    const dataReady = () => {
      if (disposed || restoring) return;
      const current = latest.current, api = getApi();
      if (!api || findMarket(api.symbol())?.symbol !== current.market.symbol || resolveInterval(api.interval()) !== current.interval) return;
      restoreDrawings(); applyOverlays();
      setLoadedContext(`${current.market.symbol}:${current.interval}`);
    };

    // A fast/cached getBars can finish before event listeners attach. Only use
    // actual non-empty history for the selected context as the backup signal.
    function scheduleHistoryCheck() {
      clearTimeout(historyTimer);
      historyTimer = setTimeout(() => {
        if (!initialized || disposed || restoring) return;
        const current = latest.current;
        if (!datafeed.hasLoadedHistory(current.market, current.interval)) return;
        try { dataReady(); }
        catch (cause) { tell(cause instanceof Error ? cause.message : 'GoCharting data readiness could not be checked.'); }
      }, 0);
    }

    const saveLayout = (quiet = false) => {
      if (!widget || restoring || pendingRestore || latest.current.terms || overlayWasRendered || overlay.size) {
        if (!quiet) tell('Save layouts from a chart without a published setup; personal drawings are saved separately.');
        return;
      }
      try {
        if (!widget.save) throw new Error('Layout saving is unavailable in this SDK build.');
        const blob = widget.save();
        if (blob === undefined || blob === null) throw new Error('The SDK did not return a layout snapshot.');
        writeChartLayout(currentKey, blob);
        if (!quiet) tell('Layout saved on this device.');
      } catch (cause) { if (!quiet) tell(cause instanceof Error ? cause.message : 'Layout could not be saved.'); }
    };

    const eraseDrawings = () => {
      if (!widget || disposed || restoring || pendingRestore) return;
      const api = getApi();
      if (!api?.removeAllShapes) { tell('Drawing removal is unavailable in this SDK build.'); return; }
      clearTimeout(drawingTimer);
      updatingShapes = true;
      let erased = false;
      try {
        // Remove drawings in all visible charts, not indicators or candle data.
        for (let index = 1; index < (widget.chartsCount?.() ?? 1); index++) widget.chart(index).removeAllShapes?.();
        api.removeAllShapes();
        overlay.clear();
        const state = validateLineTools(api.getLineToolsState?.());
        if (!state || Object.values(state.charts).some(pane => Object.keys(pane.objects).length > 0)) throw new Error('The SDK did not confirm that all drawings were erased.');
        erased = true;
        persistErasedDrawings(currentKey, userId, currentMarket, state);
        // Refresh the existing device-local layout snapshot without its old drawings.
        if (readPreference(currentKey + ':layout') !== null) saveLayout(true);
        tell('');
        useUIStore.getState().addToast({ type: 'success', message: 'Personal drawings cleared.' });
      } catch (cause) {
        tell(erased ? 'Drawings erased for this visit, but local storage could not be updated.' : cause instanceof Error ? cause.message : 'Drawings could not be erased.');
      } finally {
        updatingShapes = false;
        // Published setup levels are analysis, not personal annotations.
        applyOverlays();
      }
    };

    const unbindEvents = () => {
      for (const stop of subscriptions) {
        try { stop(); } catch (cause) { console.warn('GoCharting event cleanup failed', cause); }
      }
      subscriptions = []; boundLayout = undefined;
    };

    const bindEvents = () => {
      unbindEvents();
      if (!widget) return;
      const api = getApi(); if (!api) throw new Error('GoCharting primary chart is not ready.');
      boundLayout = widget.layout?.();
      const dataLoaded = api.onDataLoaded?.();
      if (!dataLoaded || typeof dataLoaded.subscribe !== 'function') throw new Error(startupError || 'GoCharting data-loaded event is not ready.');
      subscriptions.push(subscribeToEvent(dataLoaded, dataReady));
      subscriptions.push(subscribeToEvent(api.onSymbolChanged?.(), () => {
        if (disposed || restoring || syncGuard) return;
        // The external instrument strip owns the primary analysis symbol. Comparisons stay separate.
        const requested = latest.current.market;
        if (findMarket(api.symbol())?.symbol !== requested.symbol) {
          syncGuard = true;
          try { api.setSymbol(sdkSymbol(requested)); } finally { syncGuard = false; }
        } else if (api.dataReady) api.dataReady(dataReady);
      }));
      subscriptions.push(subscribeToEvent(api.onIntervalChanged?.(), () => {
        if (disposed || restoring || syncGuard) return;
        const current = latest.current, next = resolveInterval(api.interval());
        if (expectedInterval) {
          if (next === expectedInterval) { expectedInterval = undefined; clearTimeout(intervalTimer); }
          return;
        }
        if (next && current.onIntervalChange && next !== current.interval) current.onIntervalChange(next);
        else if (next !== current.interval) { syncGuard = true; try { api.setInterval(sdkInterval(current.interval)); } finally { syncGuard = false; } }
      }));
      subscriptions.push(subscribeToEvent(api.onDrawingEvent?.(), () => {
        if (disposed || updatingShapes || restoring) return;
        clearTimeout(drawingTimer);
        drawingTimer = setTimeout(() => { applyOverlays(); saveDrawings(); }, 250);
      }));
      const listener = () => { saveDrawings(); saveLayout(true); };
      const unsub = widget.subscribe?.('onAutoSaveNeeded', listener);
      subscriptions.push(typeof unsub === 'function' ? unsub : () => widget?.unsubscribe?.('onAutoSaveNeeded', listener));
    };

    const syncContext = () => {
      if (!widget || disposed || restoring) return;
      const api = getApi(); if (!api) return;
      const current = latest.current;
      const changedMarket = currentMarket.symbol !== current.market.symbol;
      if (changedMarket) {
        saveDrawings(); saveLayout(true);
        currentMarket = current.market; currentKey = preferenceKey(userId, currentMarket, mode);
        pendingRestore = true; setStatus('');
        if (widget.chartsCount?.() === 1) datafeed.cancelHistory();
        updatingShapes = true;
        try { api.removeAllShapes?.(); overlay.clear(); } finally { updatingShapes = false; }
      }
      syncGuard = true;
      try {
        if (findMarket(api.symbol())?.symbol !== current.market.symbol) api.setSymbol(sdkSymbol(current.market));
        if (resolveInterval(api.interval()) !== current.interval) {
          expectedInterval = current.interval;
          clearTimeout(intervalTimer);
          api.setInterval(sdkInterval(current.interval));
          if (resolveInterval(api.interval()) === current.interval) expectedInterval = undefined;
          else intervalTimer = setTimeout(() => { expectedInterval = undefined; }, 2000);
        }
      } finally { syncGuard = false; }
      if (api.dataReady) api.dataReady(dataReady);
      else if (!pendingRestore) applyOverlays();
      scheduleHistoryCheck();
    };

    const restoreLayout = async (quiet = false) => {
      if (!widget || restoring || latest.current.terms || overlayWasRendered) { if (!quiet) tell('Restore a layout from a chart without a published setup.'); return; }
      const blob = readChartLayout(currentKey);
      if (!blob) { if (!quiet) tell('No layout has been saved for this market.'); return; }
      if (!widget.load) { if (!quiet) tell('Layout restoration is unavailable in this SDK build.'); return; }
      restoring = true;
      try {
        await Promise.race([
          Promise.resolve(widget.load(blob)),
          new Promise<never>((_resolve, reject) => { layoutTimer = setTimeout(() => reject(new Error('Saved layout restoration timed out. You can retry it from the chart toolbar.')), 7_000); }),
        ]);
        if (disposed) return;
        // A device-local snapshot must not override the website's current theme.
        syncWebsiteTheme(widget, latestTheme.current);
        bindEvents();
        pendingRestore = true;
        if (!quiet) tell('Saved layout restored.');
      } catch (cause) { tell(cause instanceof Error ? cause.message : 'Saved layout could not be restored.'); }
      finally { clearTimeout(layoutTimer); restoring = false; if (!disposed) syncContext(); }
    };

    const fail = (message: string) => {
      if (disposed || failed) return;
      failed = true;
      startup?.dispose();
      latest.current.onFailure(message.replaceAll(licenseKey, '[redacted]'));
    };
    void loadGoCharting(scriptUrl).then(sdk => {
      if (disposed || !host.current) return;
      const current = latest.current;
      startup = createChartStartup({
        onFailure: fail,
        initialize: () => {
          if (disposed || !widget) throw new Error('GoCharting widget is not ready.');
          startupError = '';
          if (typeof widget.chart !== 'function' || typeof widget.destroy !== 'function') throw new Error('The SDK did not expose the required widget API.');
          try {
            const api = primaryChart(widget);
            if (!api || typeof api.setSymbol !== 'function' || typeof api.setInterval !== 'function' || typeof api.createShape !== 'function' || typeof api.removeEntity !== 'function' || typeof api.getLineToolsState !== 'function' || typeof api.applyLineToolsState !== 'function' || typeof api.removeAllShapes !== 'function' || typeof api.dataReady !== 'function') {
              throw new Error('The GoCharting SDK is missing required chart tools.');
            }
            // Merely receiving a chart wrapper does not prove the backing chart store exists.
            if (!findMarket(api.symbol()) || !resolveInterval(api.interval())) throw new Error(startupError || 'GoCharting chart store is not ready.');
            bindEvents();
            // Several SDK methods report through onError instead of throwing.
            if (startupError) throw new Error(startupError);
            // Only commit readiness once the initial symbol/timeframe sync works as well.
            syncContext();
            if (startupError) throw new Error(startupError);
          } catch (cause) {
            // Never leave partially bound listeners behind when the readiness probe retries.
            unbindEvents();
            throw cause;
          }
          initialized = true;
          widgetRef.current = widget;
          updateRef.current = syncContext; applyOverlaysRef.current = applyOverlays; eraseRef.current = eraseDrawings;
          appliedThemeRef.current = latestTheme.current;
          const initial = latest.current;
          lastSyncPropsRef.current = `${initial.market.symbol}:${initial.interval}:${initial.termsKey ?? ''}:${initial.terms?.entryLow ?? ''}:${initial.terms?.entryHigh ?? ''}:${initial.terms?.targetOne ?? ''}:${initial.terms?.targetTwo ?? ''}:${initial.terms?.stop ?? ''}:${initial.terms?.tickSize ?? ''}:${initial.terms?.focus ?? ''}:${initial.terms?.trend ?? ''}:${JSON.stringify(initial.waitZones ?? [])}`;
          setReady(true);
          if (!latest.current.terms && readPreference(currentKey + ':layout') !== null) void restoreLayout(true);
          else scheduleHistoryCheck();
        },
      });
      widget = sdk.createChart('#' + hostId, {
        symbol: sdkSymbol(current.market), interval: sdkInterval(current.interval), datafeed: datafeed.feed, licenseKey,
        ...chartThemeOptions(latestTheme.current),
        custom_font_family: 'IBM Plex Sans, system-ui, sans-serif', autosize: true,
        defaultInitialChartConfig: { settings: { zone: chartDisplayTimeZone } },
        disableSearch: true, disableCompare: true, hideDrawingToolBar: false, header_widget_buttons_mode: 'adaptive',
        disabled_features: ['header_symbol_search', 'header_saveload'], autoSave: false, auto_save_delay: 5,
        // No order, account, broker, paper-trading or position APIs are registered by Snyprr.
        trading: { enableTrading: false, showOpenOrders: false, showPositions: false, showExecutions: false, showNotifications: false, showReverseButton: false, quickTradeMode: false },
        appCallback: ({ eventType }: { eventType?: string }) => {
          // The documented CHART_SELECTED event is emitted after a native layout change and pane selection.
          // Native layout selection never changes the primary setup context.
          if (eventType !== 'CHART_SELECTED') return;
          queueMicrotask(() => {
            if (!widget || !initialized || disposed || restoring) return;
            if (widget.layout?.() !== boundLayout) { bindEvents(); syncContext(); }
            else applyOverlays();
          });
        },
        onReady: startup.onReady,
        onError: (cause: unknown) => {
          const message = cause instanceof Error ? cause.message : typeof cause === 'string' ? cause : 'GoCharting reported an error.';
          if (disposed || failed) return;
          if (!initialized) { startupError = message; startup?.reportError(message); }
          else setHistoryError(message.replaceAll(licenseKey, '[redacted]'));
        },
      });
    }).catch(cause => fail(cause instanceof Error ? cause.message : 'GoCharting could not start.'));

    return () => {
      startup?.dispose(); clearTimeout(drawingTimer); clearTimeout(intervalTimer); clearTimeout(historyTimer); clearTimeout(layoutTimer);
      if (initialized) { saveDrawings(); saveLayout(true); }
      disposed = true;
      unbindEvents(); datafeed.dispose();
      // Partially initialized SDK instances may throw when cleaning up: still release every local resource.
      try { widget?.destroy(); } catch (cause) { console.warn('GoCharting widget cleanup failed', cause); }
      finally { widgetRef.current = null; updateRef.current = null; applyOverlaysRef.current = null; eraseRef.current = null; }
    };
  }, [archiveEnd, hostId, userId, mode, retry, scriptUrl, licenseKey]);

  useEffect(() => {
    if (!ready) return;
    const signature = `${market.symbol}:${interval}:${termsKey ?? ''}:${terms?.entryLow ?? ''}:${terms?.entryHigh ?? ''}:${terms?.targetOne ?? ''}:${terms?.targetTwo ?? ''}:${terms?.stop ?? ''}:${terms?.tickSize ?? ''}:${terms?.focus ?? ''}:${terms?.trend ?? ''}:${JSON.stringify(waitZones ?? [])}`;
    if (signature === lastSyncPropsRef.current) return;
    lastSyncPropsRef.current = signature;
    updateRef.current?.();
  }, [market.symbol, interval, termsKey, terms?.entryLow, terms?.entryHigh, terms?.targetOne, terms?.targetTwo, terms?.stop, terms?.tickSize, terms?.focus, terms?.trend, waitZones, ready]);
  // The evaluated SDK mounts its own header. Replace only its theme menu, with
  // a scoped React portal so toolkit menu redraws cannot orphan our controls.
  useEffect(() => {
    const element = host.current;
    if (!element || !ready) return;
    const mount = document.createElement('span');
    mount.className = 'gocharting-app-tools';
    let mounted = false;
    const coarse = window.matchMedia('(pointer: coarse)');
    let allowInline = false;
    const attach = () => {
      allowInline = chartToolbarFits(element.clientWidth, window.innerWidth, coarse.matches);
      const target = allowInline ? element.querySelector('#top-bar #more-features') : null;
      if (target && mount.parentElement !== target) {
        target.append(mount);
        mounted = true;
        setToolbarMount(mount);
      } else if (!target && mounted) {
        mount.remove();
        mounted = false;
        setToolbarMount(null);
      }
    };
    // Preserve chart settings such as grids, legends and axes, but hide the
    // background editors. The website's semantic canvas token is authoritative.
    const restrictBackground = (root: Element) => {
      if (!root.textContent?.includes('Background') || !root.textContent.includes('Gradient')) return;
      const labels = [root, ...root.querySelectorAll('div')];
      for (const label of labels) {
        if (label.children.length || label.textContent?.trim() !== 'Background') continue;
        const heading = label.parentElement;
        const divider = heading?.nextElementSibling;
        const controls = divider?.nextElementSibling;
        if (!controls?.textContent?.includes('Linear') || !controls.textContent.includes('Gradient')) continue;
        for (const item of [heading, divider, controls]) item?.setAttribute('data-snyppr-background-control', '');
      }
    };
    let frame = 0;
    const pendingNodes = new Set<Element>();
    const scheduleAttach = () => {
      if (!frame) frame = requestAnimationFrame(() => {
        frame = 0;
        attach();
        if (pendingNodes.size) {
          for (const node of pendingNodes) {
            if (node.isConnected) restrictBackground(node);
          }
          pendingNodes.clear();
        }
      });
    };
    const observer = new MutationObserver(records => {
      let needsFrame = allowInline && !mount.isConnected;
      for (const record of records) for (const node of record.addedNodes) {
        if (node instanceof Element && node.childElementCount > 0 && node.id !== 'main-tooltip' && node.tagName !== 'CANVAS' && node.tagName !== 'SVG') {
          pendingNodes.add(node);
          needsFrame = true;
        }
      }
      if (needsFrame) scheduleAttach();
    });
    const resizeObserver = new ResizeObserver(scheduleAttach);
    attach(); restrictBackground(element);
    observer.observe(element, { childList: true, subtree: true });
    resizeObserver.observe(element);
    coarse.addEventListener('change', scheduleAttach);
    return () => { observer.disconnect(); resizeObserver.disconnect(); coarse.removeEventListener('change', scheduleAttach); cancelAnimationFrame(frame); pendingNodes.clear(); mount.remove(); setToolbarMount(null); };
  }, [ready]);

  // Measure the actual SDK host, not the screen or an estimated toolbar height.
  // The customer focus mode changes layout once, without remounting the chart.
  useEffect(() => {
    const element = host.current;
    const widget = widgetRef.current;
    if (!ready || !element || !widget?.resize) return;
    let frame = 0;
    let lastWidth = 0, lastHeight = 0;
    const resize = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const width = element.clientWidth, height = element.clientHeight;
        if (!width || !height || (width === lastWidth && height === lastHeight)) return;
        lastWidth = width; lastHeight = height;
        try { widget.resize?.(width, height); }
        catch { setStatus('The chart could not resize. Exit full screen or retry the chart.'); }
      });
    };
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    document.addEventListener('fullscreenchange', resize);
    resize();
    return () => {
      observer.disconnect(); cancelAnimationFrame(frame);
      document.removeEventListener('fullscreenchange', resize);
    };
  }, [ready]);
  useEffect(() => {
    const widget = widgetRef.current;
    if (!widget || !ready || appliedThemeRef.current === theme) return;
    appliedThemeRef.current = theme;
    try {
      syncWebsiteTheme(widget, theme);
      applyOverlaysRef.current?.();
    } catch { setStatus('The chart theme could not be updated.'); }
  }, [theme, ready]);

  async function toggleFullscreen(animate: boolean) {
    if (props.onToggleFocusMode) { props.onToggleFocusMode(animate); return; }
    try {
      if (document.fullscreenElement === fullscreenRoot.current) await document.exitFullscreen();
      else await fullscreenRoot.current?.requestFullscreen();
    } catch { setStatus('Full screen is unavailable in this browser.'); }
  }
  const expanded = props.focusMode ?? fullscreen;
  const controls = <>
    <button type="button" className="gocharting-app-tool" aria-label="Clear chart drawings" title="Clear chart drawings (keeps indicators and setup levels)" disabled={!ready || loadedContext !== `${market.symbol}:${interval}`} onClick={() => eraseRef.current?.()}><Eraser size={18} aria-hidden="true" /></button>
    <button type="button" ref={fullscreenButton} data-chart-focus-toggle className="gocharting-app-tool" aria-label={expanded ? 'Exit chart focus mode' : 'Expand chart'} title={expanded ? 'Exit chart focus mode (Esc)' : 'Expand chart'} aria-pressed={expanded} onClick={event => void toggleFullscreen(event.detail > 0)}>{expanded ? <Minimize size={18} aria-hidden="true" /> : <Maximize size={18} aria-hidden="true" />}</button>
  </>;
  return <section className="market-frame gocharting-frame" aria-label={`${market.coin}/USDT analytical chart`}>
    {!props.quoteInRail && <header className="market-header gocharting-header">
      <InstrumentQuote market={market} current={props.current} change={props.change} freshness={props.freshness} at={props.at} archiveEnd={archiveEnd} />
    </header>}
    {ready && (toolbarMount ? createPortal(controls, toolbarMount) : <div className="gocharting-control-fallback">{controls}</div>)}
    <div className="gocharting-surface" data-chart-area>
      <div id={hostId} ref={host} className="gocharting-sdk-host" />
      {(!ready || loadedContext !== `${market.symbol}:${interval}`) && (
        <ChartSkeleton
          tools={!ready}
          plotOnly={ready}
          label={ready ? `Loading ${market.coin}/USDT candles…` : props.recovering ? 'Reconnecting chart…' : 'Loading chart…'}
        />
      )}
    </div>
    {historyError && <div className="chart-notice" role="status"><span>{historyError}</span><Button variant="outline" size="sm" onClick={() => { props.onRetry(); setRetry(value => value + 1); }}>Retry chart</Button></div>}
    {status && <p className="chart-notice" role="status">{status}</p>}
  </section>;
});

export default GoChartingChart;
