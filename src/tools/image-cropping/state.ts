import { computed, signal } from '@preact/signals';
import { chooseGrid, cellRects, sheetSize, type SheetKind } from './layout/grid';
import type { Placement } from './layout/fit';
import { effectiveSize, type Rotation } from './layout/rotate';
import { createHistory } from './history';

export interface Photo {
  id: string;
  blob: Blob;
  /** Original (EXIF-oriented) pixel size, before the user's rotation. */
  w: number;
  h: number;
  rotation: Rotation;
  placement: Placement;
}

/** Size as shown after rotation. */
export const photoSize = (p: Photo) => effectiveSize(p.w, p.h, p.rotation);

export const photos = signal<Photo[]>([]);
/** Downscaled decoded bitmaps for fast preview drawing; not persisted. */
export const previews = new Map<string, ImageBitmap>();
/** Bumped when a preview bitmap arrives or changes, so the canvas redraws. */
export const previewTick = signal(0);
export const history = createHistory<Photo[]>(
  () => photos.value,
  (v) => (photos.value = v),
);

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
/** Photo currently lifted for a move (long-press or grip). */
export const lifted = signal<string | null>(null);
/** Photo being long-pressed (charging toward a lift). */
export const pressing = signal<string | null>(null);
/** Cell highlighted as a drop target, or -1. */
export const dropTarget = signal(-1);
/** True while files are being dragged over the tool from outside the browser. */
export const dragActive = signal(false);
export const notice = signal('');

export interface ToastState {
  message: string;
  actionLabel?: string;
  run?: () => void;
}
export const toast = signal<ToastState | null>(null);

/** Where the sheet is on screen; set by Preview, read for hit-testing. Not reactive. */
export const geometry = { el: null as HTMLElement | null, scale: 0 };

export const sheet = computed(() => sheetSize(sheetKind.value, landscape.value));

export const grid = computed(() => {
  const n = Math.max(1, photos.value.length);
  const auto = chooseGrid(
    n,
    photos.value.map((p) => {
      const s = photoSize(p);
      return s.w / s.h;
    }),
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
