import type { ChartApi, ShapeInput } from './gocharting-loader';

export const setupDrawingPane = 'MAIN_CHART';
type Drawings = Map<string, { id: string; signature: string }>;

export function syncSetupDrawings(api: ChartApi, owned: Drawings, desired: ReadonlyMap<string, ShapeInput>, systemIds: Set<string>) {
  const pane = api.getLineToolsState?.()?.charts[setupDrawingPane];
  if (!pane || !api.createShape || !api.removeEntity) return;
  for (const [key, drawing] of owned) {
    if (!Object.hasOwn(pane.objects, drawing.id)) {
      owned.delete(key);
    } else if (drawing.signature !== JSON.stringify(desired.get(key))) {
      api.removeEntity(drawing.id, setupDrawingPane);
      const updated = api.getLineToolsState?.()?.charts[setupDrawingPane];
      if (!updated || Object.hasOwn(updated.objects, drawing.id)) {
        throw new Error('The chart did not clear an old setup level.');
      }
      owned.delete(key);
    }
  }
  for (const [key, spec] of desired) {
    if (owned.has(key)) continue;
    const id = api.createShape(spec);
    if (!id) throw new Error('The chart did not return a setup drawing ID.');
    owned.set(key, { id, signature: JSON.stringify(spec) });
    systemIds.add(id);
  }
}
