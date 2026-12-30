/** Public evaluation SDK used when no hosted GoCharting credentials are configured. */
const DEMO_KEY = 'demo-550e8400-e29b-41d4-a716-446655440000';
const DEMO_SCRIPT_URL = `https://gocharting.com/sdk/library/${DEMO_KEY}/index.umd.js`;

export type GoChartingConfig = { scriptUrl: string; licenseKey: string };

export function resolveGoChartingConfig({ dev, production, origin, sdkUrl, browserKey, demo }: {
  dev: boolean;
  production: boolean;
  origin: string;
  sdkUrl?: string;
  browserKey?: string;
  demo?: string;
}): { config: GoChartingConfig; error?: never } | { config?: never; error: string } {
  const script = sdkUrl?.trim();
  const licenseKey = browserKey?.trim();
  const { hostname } = new URL(origin);
  if (dev && !['localhost', '127.0.0.1', '[::1]'].includes(hostname)) {
    return { error: 'Open the local development server on localhost to use the chart.' };
  }
  if ((dev || production) && !script && !licenseKey && demo !== 'false') {
    return { config: { scriptUrl: DEMO_SCRIPT_URL, licenseKey: DEMO_KEY } };
  }

  if (!script || !licenseKey) return { error: 'GoCharting needs an SDK URL and browser license key for this deployment.' };

  let url: URL;
  try {
    url = new URL(script, origin);
  } catch {
    return { error: 'The configured GoCharting SDK URL is invalid.' };
  }
  const secureOrSameSite = url.protocol === 'https:' || (url.protocol === 'http:' && url.origin === origin);
  if (!secureOrSameSite || url.username || url.password) {
    return { error: 'The GoCharting SDK URL must use HTTPS or point to this site.' };
  }
  return { config: { scriptUrl: url.href, licenseKey } };
}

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
export function loadGoCharting(scriptUrl: string): Promise<GoChartingSdk> {
  if (loading) return loading;
  loading = new Promise<GoChartingSdk>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = scriptUrl;
    script.async = true;
    script.referrerPolicy = 'strict-origin-when-cross-origin';
    const fail = (message: string) => {
      clearTimeout(timeout);
      script.onload = null;
      script.onerror = null;
      script.remove();
      reject(new Error(message));
    };
    const timeout = window.setTimeout(() => fail('GoCharting SDK did not load in time.'), 15_000);
    script.onload = () => {
      clearTimeout(timeout);
      if (typeof window.GoChartingSDK?.createChart !== 'function') {
        fail('The GoCharting script did not expose the chart SDK.');
        return;
      }
      resolve(window.GoChartingSDK);
    };
    script.onerror = () => fail('The GoCharting SDK could not be loaded.');
    document.head.append(script);
  }).catch(error => { loading = undefined; throw error; });
  return loading;
}

export function subscribeToEvent(subscription: Subscription | undefined, callback: (...args: unknown[]) => void) {
  if (!subscription) return () => {};
  const stop = subscription.subscribe(callback);
  return typeof stop === 'function' ? stop : () => subscription.unsubscribe?.(callback);
}
