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

export const DEFAULTS = {
  sheetKind: '4x6' as SheetKind,
  landscape: true,
  rows: 3 as number | null,
  cols: 3 as number | null,
  gutterIn: 0.1,
  marginIn: 0.1,
  borderColor: '#ffffff',
  cutMarks: true,
  unitMm: false,
};

export const sheetKind = signal<SheetKind>(DEFAULTS.sheetKind);
export const landscape = signal(DEFAULTS.landscape);
export const rowsOverride = signal<number | null>(DEFAULTS.rows);
export const colsOverride = signal<number | null>(DEFAULTS.cols);
export const gutterIn = signal(DEFAULTS.gutterIn);
export const marginIn = signal(DEFAULTS.marginIn);
export const borderColor = signal(DEFAULTS.borderColor);
export const cutMarks = signal(DEFAULTS.cutMarks);
export const unitMm = signal(DEFAULTS.unitMm);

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
/** True when a HEIC photo could not be converted because the decoder could not be fetched. */
export const heicDecoderMissing = signal(false);
/** Photo whose cell the pointer is over; drives the floating buttons (CSS :hover goes stale after drags). */
export const hovered = signal<string | null>(null);

export interface ConfirmRequest {
  title: string;
  body: string;
  confirmLabel: string;
  /** Optional checkbox shown in the dialog. */
  checkbox?: { label: string };
  resolve: (r: { ok: boolean; checked: boolean }) => void;
}
export const confirmRequest = signal<ConfirmRequest | null>(null);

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
