const vitePreloadErrors = new WeakSet<object>();

export function recordVitePreloadError(event: Event) {
  const { payload } = event as Event & { payload?: unknown };
  if (typeof payload === 'object' && payload !== null) vitePreloadErrors.add(payload);
  // Leave the rejection intact so the route that needs the chunk can show its boundary.
}

const chunkErrorMessage = /failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed|loading (?:css )?chunk [\w.-]+ failed|unable to preload css/i;

export function isChunkLoadError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  if (vitePreloadErrors.has(error)) return true;
  return error instanceof Error && (error.name === 'ChunkLoadError' || chunkErrorMessage.test(error.message));
}

export function claimChunkReload(getStorage: () => Pick<Storage, 'getItem' | 'setItem'>, build: string): boolean {
  try {
    const storage = getStorage();
    const key = `snyppr:chunk-reload:${build}`;
    if (storage.getItem(key) !== null) return false;
    storage.setItem(key, '1');
    return true;
  } catch {
    // A reload is only safe when its marker can survive navigation.
    return false;
  }
}
