import { get, set } from 'idb-keyval';
import { effect } from '@preact/signals';
import {
  photos,
  previews,
  sheetKind,
  landscape,
  rowsOverride,
  colsOverride,
  gutterIn,
  marginIn,
  borderColor,
  cutMarks,
  unitMm,
  type Photo,
} from './state';
import { makePreview } from './images';

const KEY = 'image-cropping/last';

interface Saved {
  photos: Photo[];
  sheetKind: typeof sheetKind.value;
  landscape: boolean;
  rows: number | null;
  cols: number | null;
  gutter: number;
  margin: number;
  color: string;
  cutMarks: boolean;
  mm: boolean;
}

export async function restore(): Promise<void> {
  try {
    const s = await get<Saved>(KEY);
    if (!s) return;
    sheetKind.value = s.sheetKind;
    landscape.value = s.landscape;
    rowsOverride.value = s.rows;
    colsOverride.value = s.cols;
    gutterIn.value = s.gutter;
    marginIn.value = s.margin;
    borderColor.value = s.color;
    cutMarks.value = s.cutMarks;
    unitMm.value = s.mm;
    for (const p of s.photos) previews.set(p.id, await makePreview(p.blob, p.w, p.h));
    photos.value = s.photos;
  } catch {
    /* corrupted or unavailable storage: start fresh */
  }
}

/** Debounced autosave of the current collage. Returns a disposer. */
export function startAutosave(): () => void {
  let timer: number | undefined;
  const dispose = effect(() => {
    const snapshot: Saved = {
      photos: photos.value,
      sheetKind: sheetKind.value,
      landscape: landscape.value,
      rows: rowsOverride.value,
      cols: colsOverride.value,
      gutter: gutterIn.value,
      margin: marginIn.value,
      color: borderColor.value,
      cutMarks: cutMarks.value,
      mm: unitMm.value,
    };
    clearTimeout(timer);
    timer = window.setTimeout(() => void set(KEY, snapshot).catch(() => undefined), 500);
  });
  return () => {
    dispose();
    clearTimeout(timer);
  };
}
