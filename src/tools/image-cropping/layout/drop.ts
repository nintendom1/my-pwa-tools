export type DropAction = { kind: 'append' } | { kind: 'replace'; index: number };

/**
 * Where files dropped from outside land. They fill the next free slot; only when every slot is
 * taken does a single file dropped on a photo replace it.
 */
export function dropAction(
  photoCount: number,
  cellCount: number,
  fileCount: number,
  hitIndex: number,
): DropAction {
  const full = photoCount >= cellCount;
  if (full && fileCount === 1 && hitIndex >= 0 && hitIndex < photoCount) {
    return { kind: 'replace', index: hitIndex };
  }
  return { kind: 'append' };
}
