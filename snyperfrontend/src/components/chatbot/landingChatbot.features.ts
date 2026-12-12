// Hashed character 3-5 grams plus whole words. The trainer and the browser share this
// exact feature function, so a model can only disagree with its training data through
// int8 weight quantization.
export const FEATURE_BUCKETS = 4096;
const FEATURE_SCALE = 10;

export function normalizeText(text: string): string {
  return (text.normalize('NFKC').toLowerCase().replace(/['’]/gu, '').match(/[\p{L}\p{N}]+/gu) ?? []).join(' ');
}

function bucket(gram: string): number {
  // FNV-1a over UTF-16 code units.
  let hash = 0x811c9dc5;
  for (let index = 0; index < gram.length; index += 1) {
    hash ^= gram.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) % FEATURE_BUCKETS;
}

/** Returns raw bucket counts for normalized text. */
export function featureCounts(normalized: string): Map<number, number> {
  const counts = new Map<number, number>();
  const add = (gram: string) => {
    const id = bucket(gram);
    counts.set(id, (counts.get(id) ?? 0) + 1);
  };
  const padded = ' ' + normalized + ' ';
  for (let size = 3; size <= 5; size += 1) {
    for (let start = 0; start + size <= padded.length; start += 1) add(padded.slice(start, start + size));
  }
  for (const word of normalized.split(' ')) if (word) add('w:' + word);
  return counts;
}

/** Log-scaled, IDF-weighted, L2-normalized sparse vector. */
export function featureVector(counts: ReadonlyMap<number, number>, idf: ArrayLike<number>): [number, number][] {
  const entries: [number, number][] = [];
  let norm = 0;
  for (const [id, count] of counts) {
    const value = Math.log1p(count) * idf[id];
    entries.push([id, value]);
    norm += value * value;
  }
  const scale = norm ? FEATURE_SCALE / Math.sqrt(norm) : 0;
  return entries.map(([id, value]) => [id, value * scale]);
}
