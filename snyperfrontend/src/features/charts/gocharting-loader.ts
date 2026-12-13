/** Official public Quick Start distribution. This module is loaded only by loopback dev builds. */
const DEMO_KEY = 'demo-550e8400-e29b-41d4-a716-446655440000';
const SCRIPT_URL = `https://gocharting.com/sdk/library/${DEMO_KEY}/index.umd.js`;

type Subscription = { subscribe(callback: (...args: unknown[]) => void): (() => void) | void; unsubscribe?(callback?: (...args: unknown[]) => void): void };
export type ShapeInput = { type: string; name: string; shape: Record<string, unknown>; appearance?: Record<string, unknown>; options?: Record<string, unknown>; chartId?: string; visible?: boolean };
export type LineToolsState = { charts: Record<string, { objects: Record<string, unknown>; objectGroups?: Record<string, { objectIds?: string[]; [key: string]: unknown }> }> };
export interface ChartApi {
  symbol(): string | null; interval(): string | null;
  setSymbol(symbol: string): void; setInterval(interval: string): void;
  onSymbolChanged?(): Subscription; onIntervalChanged?(): Subscription; onDataLoaded?(): Subscription; onDrawingEvent?(): Subscription;
  dataReady?(callback: () => void): void;
  createShape?(shape: ShapeInput): string; removeEntity?(id: string, chartId?: string): void;
  removeAllShapes?(): void; getAllShapes?(): { id: string; shape?: Record<string, unknown> }[];
  getLineToolsState?(): LineToolsState; applyLineToolsState?(state: LineToolsState): void;
  getVisibleRange?(): { from: number; to: number } | null;
  executeActionById?(id: string): void;
}
export interface GoChartingWidget {
  activeChart(): ChartApi; chart(index: number): ChartApi;
  layout?(): string;
  chartsCount?(): number; setTheme(theme: 'light' | 'dark'): void; destroy(): void;
  resize?(width: number, height: number): void;
  applyOverrides?(overrides: Record<string, unknown>): void;
  supportedChartTypes?(): string[]; getStudiesList?(): unknown[];
  save?(): unknown; load?(state: unknown): Promise<unknown> | void;
  subscribe?(event: string, callback: (...args: unknown[]) => void): (() => void) | void;
  unsubscribe?(event: string, callback: (...args: unknown[]) => void): void;
}
type GoChartingSdk = { createChart(container: string, config: Record<string, unknown>): GoChartingWidget };
declare global { interface Window { GoChartingSDK?: GoChartingSdk } }

let loading: Promise<GoChartingSdk> | undefined;
export function loadGoChartingDemo(): Promise<GoChartingSdk> {
  if (!import.meta.env.DEV || !['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname)) {
    return Promise.reject(new Error('The documented GoCharting demo is available only for local evaluation.'));
  }
  if (window.GoChartingSDK?.createChart) return Promise.resolve(window.GoChartingSDK);
  if (loading) return loading;
  loading = new Promise<GoChartingSdk>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT_URL;
    script.async = true;
    script.referrerPolicy = 'strict-origin-when-cross-origin';
    const fail = (message: string) => { clearTimeout(timeout); script.remove(); reject(new Error(message)); };
    const timeout = window.setTimeout(() => fail('GoCharting SDK did not load in time.'), 15_000);
    script.onload = () => {
      clearTimeout(timeout);
      if (window.GoChartingSDK?.createChart) resolve(window.GoChartingSDK);
      else fail('GoCharting did not expose the expected chart SDK.');
    };
    script.onerror = () => fail('The official GoCharting demo bundle could not be loaded.');
    document.head.append(script);
  }).catch(error => { loading = undefined; throw error; });
  return loading;
}

export const demoLicenseKey = DEMO_KEY;
export function subscribeToEvent(subscription: Subscription | undefined, callback: (...args: unknown[]) => void) {
  if (!subscription) return () => {};
  const stop = subscription.subscribe(callback);
  return typeof stop === 'function' ? stop : () => subscription.unsubscribe?.(callback);
}
