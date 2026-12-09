import { computed, signal } from '@preact/signals';
import { chooseGrid, cellRects, sheetSize, type SheetKind } from './layout/grid';
import type { Placement } from './layout/fit';

export interface Photo {
  id: string;
  blob: Blob;
  /** Original (EXIF-oriented) pixel size. */
  w: number;
  h: number;
  placement: Placement;
}

export const photos = signal<Photo[]>([]);
/** Downscaled decoded bitmaps for fast preview drawing; not persisted. */
export const previews = new Map<string, ImageBitmap>();
export const sheetKind = signal<SheetKind>('4x6');
export const landscape = signal(false);
export const rowsOverride = signal<number | null>(null);
export const colsOverride = signal<number | null>(null);
export const gutterIn = signal(0.1);
export const marginIn = signal(0.1);
export const borderColor = signal('#ffffff');
export const cutMarks = signal(true);
export const unitMm = signal(false);
export const selected = signal<string | null>(null);

export const sheet = computed(() => sheetSize(sheetKind.value, landscape.value));

export const grid = computed(() => {
  const n = Math.max(1, photos.value.length);
  const auto = chooseGrid(
    n,
    photos.value.map((p) => p.w / p.h),
    sheet.value,
  );
  let rows = rowsOverride.value ?? auto.rows;
  let cols = colsOverride.value ?? auto.cols;
  // Keep enough cells for every photo.
  if (rows * cols < n) {
    if (rowsOverride.value && !colsOverride.value) cols = Math.ceil(n / rows);
    else rows = Math.ceil(n / cols);
  }
  return { rows, cols };
});

export const rects = computed(() =>
  cellRects(sheet.value, grid.value.rows, grid.value.cols, marginIn.value, gutterIn.value),
);

export function updatePhoto(id: string, patch: Partial<Photo>): void {
  photos.value = photos.value.map((p) => (p.id === id ? { ...p, ...patch } : p));
}

export function swapPhotos(a: string, b: string): void {
  const list = [...photos.value];
  const i = list.findIndex((p) => p.id === a);
  const j = list.findIndex((p) => p.id === b);
  if (i < 0 || j < 0) return;
  [list[i], list[j]] = [list[j]!, list[i]!];
  photos.value = list;
}

export function removePhoto(id: string): void {
  previews.get(id)?.close();
  previews.delete(id);
  photos.value = photos.value.filter((p) => p.id !== id);
  if (selected.value === id) selected.value = null;
}
