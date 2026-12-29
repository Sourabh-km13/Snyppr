import type { ChartApi, LineToolsState } from './gocharting-loader';
import type { Market } from './market-domain';

const MAX_SIZE = 500_000;
export const chartDisplayTimeZone = 'Asia/Kolkata';

export function preferenceKey(userId: string | undefined, market: Market, mode: 'chart' | 'admin') {
  return `snyppr:gocharting:v1:${userId ?? 'guest'}:${mode}:${market.symbol}`;
}

export function readPreference(key: string): unknown {
  try {
    const raw = localStorage.getItem(key);
    return raw && raw.length <= MAX_SIZE ? JSON.parse(raw) : null;
  } catch { return null; }
}

export function writePreference(key: string, value: unknown) {
  const serialized = JSON.stringify(value);
  if (!serialized || serialized.length > MAX_SIZE) throw new Error('The saved chart exceeds the local storage limit.');
  localStorage.setItem(key, serialized);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function readChartLayout(key: string): unknown {
  const saved = readPreference(key + ':layout');
  if (!isRecord(saved)) return saved;
  if (saved.kind === 'snyppr-chart-layout') return saved.snapshot;
  if (saved.kind !== 'gocharting-layout' || saved.version !== 1 || !Array.isArray(saved.charts)) return saved;

  // Legacy layouts captured the old UTC display default. Leave exchange metadata alone.
  for (const pane of saved.charts) {
    if (!isRecord(pane)) continue;
    const settings = [pane.settings, isRecord(pane.config) ? pane.config.settings : undefined];
    for (const entry of settings) {
      if (isRecord(entry) && entry.zone === 'Etc/UTC') entry.zone = chartDisplayTimeZone;
    }
  }
  return saved;
}

export function writeChartLayout(key: string, snapshot: unknown) {
  // Keep timezone choices made after the default changed, including an explicit UTC choice.
  writePreference(key + ':layout', { kind: 'snyppr-chart-layout', snapshot });
}

export function validateLineTools(value: unknown): LineToolsState | undefined {
  if (!value || typeof value !== 'object' || !('charts' in value) || !value.charts || typeof value.charts !== 'object' || Array.isArray(value.charts)) return undefined;
  const entries = Object.entries(value.charts);
  if (entries.length > 32 || !entries.every(([, pane]) => pane && typeof pane === 'object' && 'objects' in pane && !!pane.objects && typeof pane.objects === 'object' && !Array.isArray(pane.objects))) return undefined;
  return value as LineToolsState;
}

/** System-generated setup objects never become part of a personal restore snapshot. */
export function personalDrawingState(state: LineToolsState, systemIds: ReadonlySet<string>): LineToolsState {
  return { charts: Object.fromEntries(Object.entries(state.charts).map(([paneId, pane]) => {
    const objects = Object.fromEntries(Object.entries(pane.objects).filter(([id, value]) => !systemIds.has(id) && !(value && typeof value === 'object' && 'id' in value && typeof value.id === 'string' && systemIds.has(value.id))));
    const objectGroups = Object.fromEntries(Object.entries(pane.objectGroups ?? {}).flatMap(([id, group]) => {
      const objectIds = group.objectIds?.filter(objectId => objectId in objects) ?? [];
      return objectIds.length ? [[id, { ...group, objectIds }]] : [];
    }));
    return [paneId, { objects, objectGroups }];
  })) };
}

export function restorePersonalDrawings(api: ChartApi, key: string, userId: string | undefined, market: Market) {
  const saved = validateLineTools(readPreference(key + ':drawings'));
  if (saved) {
    // A saved layout can contain older copies of drawings. The separate drawing
    // snapshot (even when empty) is authoritative for the primary chart.
    api.removeAllShapes?.();
    api.applyLineToolsState?.(saved);
    return;
  }
  if (!api.createShape || !userId) return;
  // Read legacy drawings once; never delete their originals while the legacy renderer remains available.
  try {
    const level = Number(localStorage.getItem(`snypper:mark:${userId}:${market.symbol}`));
    if (Number.isFinite(level) && level > 0) api.createShape({ type: 'HORIZONTAL_LINE', name: 'Horizontal Line', shape: { y: level }, chartId: 'MAIN_CHART' });
    const trend = JSON.parse(localStorage.getItem(`snypper:trend:${userId}:${market.symbol}`) ?? 'null');
    if (Array.isArray(trend) && trend.length === 2 && trend.every(point => point && Number.isFinite(point.time) && point.time > 0 && Number.isFinite(point.price) && point.price > 0)) {
      api.createShape({ type: 'TRENDLINE', name: 'Line', shape: { p1: { x: trend[0].time * 1000, y: trend[0].price }, p2: { x: trend[1].time * 1000, y: trend[1].price } } });
    }
  } catch { /* Invalid legacy personal drawing data is not loaded into the chart. */ }
}

/** Persist a deliberate erase so neither a saved layout nor legacy marks can
 * reintroduce the user's drawings when switching markets or refreshing. */
export function persistErasedDrawings(key: string, userId: string | undefined, market: Market, state: LineToolsState) {
  const empty = { charts: Object.fromEntries(Object.keys(state.charts).map(id => [id, { objects: {}, objectGroups: {} }])) };
  writePreference(key + ':drawings', empty);
  if (userId) {
    localStorage.removeItem(`snypper:mark:${userId}:${market.symbol}`);
    localStorage.removeItem(`snypper:trend:${userId}:${market.symbol}`);
  }
}
