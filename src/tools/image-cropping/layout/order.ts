export function swapById<T extends { id: string }>(list: T[], a: string, b: string): T[] {
  const i = list.findIndex((p) => p.id === a);
  const j = list.findIndex((p) => p.id === b);
  if (i < 0 || j < 0 || i === j) return list;
  const out = [...list];
  [out[i], out[j]] = [out[j] as T, out[i] as T];
  return out;
}

/** Moves `id` so it ends up at position `to` (clamped to the end of the list). */
export function moveToIndex<T extends { id: string }>(list: T[], id: string, to: number): T[] {
  const from = list.findIndex((p) => p.id === id);
  if (from < 0) return list;
  const out = [...list];
  const [item] = out.splice(from, 1);
  out.splice(Math.min(Math.max(to, 0), out.length), 0, item as T);
  return out;
}
