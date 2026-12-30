import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/workspace-ui/button';
import type { MarketChartProps } from './chart-props';
import GoChartingChart from './GoChartingChart';
import { InstrumentSelector } from './InstrumentControls';
import { afterChartStartupFailure } from './gocharting-startup';
import { resolveGoChartingConfig } from './gocharting-loader';

export const MarketChart = memo(function MarketChart(props: MarketChartProps) {
  const workspace = useRef<HTMLDivElement>(null);
  const retryButton = useRef<HTMLButtonElement>(null);
  const [startup, setStartup] = useState({ attempt: 0, error: '' });
  const [expanded, setExpanded] = useState(false);
  const focusMode = expanded && !startup.error;
  const previousFocusMode = useRef(false);
  const animateFocusChange = useRef(false);
  const restoreFocus = useRef(false);
  const sdk = useMemo(() => resolveGoChartingConfig({
    dev: import.meta.env.DEV,
    production: import.meta.env.PROD,
    origin: window.location.origin,
    sdkUrl: import.meta.env.VITE_GOCHARTING_SDK_URL,
    browserKey: import.meta.env.VITE_GOCHARTING_LICENSE_KEY,
    demo: import.meta.env.VITE_GOCHARTING_DEMO,
  }), []);
  const toggleFocusMode = useCallback((animate = false) => {
    animateFocusChange.current = animate;
    setExpanded(value => !value);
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
      setExpanded(false);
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
    if (startup.error || !animateFocusChange.current || window.matchMedia('(prefers-reduced-motion: reduce)').matches || !root) return;
    // Resize the plot once at its final dimensions; only lightweight chrome moves.
    const shell = root.closest('.charts-shell');
    // Do not transform the header itself: its fixed mobile navigation must
    // remain anchored to the viewport throughout the return transition.
    const elements = [root.querySelector('.instrument-selector'), ...(!focusMode && shell ? [shell.querySelector('.workspace-brand'), shell.querySelector('.workspace-topbar-actions'), shell.querySelector('.analysis-rail')] : [])];
    const animations = elements.flatMap(element => element ? [element.animate([{ opacity: .84, transform: 'translateY(-3px)' }, { opacity: 1, transform: 'translateY(0)' }], { duration: 160, easing: 'cubic-bezier(.23,1,.32,1)' })] : []);
    return () => animations.forEach(animation => animation.cancel());
  }, [focusMode, startup.error]);
  const focusProps = useMemo(() => props.quoteInRail ? { focusMode, onToggleFocusMode: toggleFocusMode } : {}, [props.quoteInRail, focusMode, toggleFocusMode]);
  const onFailure = useCallback((message: string) => setStartup(previous => afterChartStartupFailure(previous, message)), []);
  useLayoutEffect(() => {
    if (startup.error && document.activeElement === workspace.current) retryButton.current?.focus({ preventScroll: true });
  }, [startup.error]);
  const retryChart = () => {
    workspace.current?.focus({ preventScroll: true });
    setExpanded(false);
    setStartup({ attempt: 0, error: '' });
  };
  const chartProps = props.quoteInRail
    ? {
        market: props.market,
        interval: props.interval,
        archiveEnd: props.archiveEnd,
        terms: props.terms,
        termsKey: props.termsKey,
        waitZones: props.waitZones,
        freshness: '',
        onMarketChange: props.onMarketChange,
        onIntervalChange: props.onIntervalChange,
        onRetry: props.onRetry,
        quoteInRail: props.quoteInRail,
      }
    : props;
  return <div ref={workspace} tabIndex={-1} className={`chart-workspace${props.quoteInRail ? ' chart-workspace-focused' : ''}`} data-focus-mode={props.quoteInRail && focusMode ? 'true' : undefined}>
    {props.onMarketChange && <InstrumentSelector market={props.market} onSelect={props.onMarketChange} />}
    {sdk.config && !startup.error
      ? <GoChartingChart key={startup.attempt} {...chartProps} {...focusProps} sdkConfig={sdk.config} fullscreenRoot={workspace} onFailure={onFailure} recovering={startup.attempt > 0} />
      : <section className="market-frame" aria-label="Market chart">
          <div className="chart-unavailable" data-chart-area>
            <div role="status">
              <h2>Chart unavailable</h2>
              <p>{sdk.error ?? startup.error}</p>
            </div>
            {sdk.config && <Button ref={retryButton} variant="outline" className="min-h-11" onClick={retryChart}>Retry chart</Button>}
          </div>
        </section>}
  </div>;
});
