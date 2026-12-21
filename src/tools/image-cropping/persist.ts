import { del, get, set } from 'idb-keyval';
import { effect } from '@preact/signals';
import {
  photos,
  history,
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

const META = 'image-cropping/meta';
const blobKey = (id: string) => `image-cropping/blob/${id}`;

type PhotoMeta = Omit<Photo, 'blob'>;
interface Saved {
  photos: PhotoMeta[];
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

/** Blobs already written, so panning/zooming only rewrites the small metadata record. */
const persistedBlobs = new Set<string>();

/** Forget what was written, after the tool's stored data was cleared from outside. */
export function forgetPersisted(): void {
  persistedBlobs.clear();
}

export async function restore(): Promise<void> {
  try {
    const s = await get<Saved>(META);
    if (!s) return;
    const restored: Photo[] = [];
    for (const m of s.photos) {
      const blob = await get<Blob>(blobKey(m.id));
      if (!blob) continue;
      previews.set(m.id, await makePreview(blob, m.w, m.h));
      persistedBlobs.add(m.id);
      restored.push({ ...m, rotation: m.rotation ?? 0, blob });
    }
    sheetKind.value = s.sheetKind;
    landscape.value = s.landscape;
    rowsOverride.value = s.rows;
    colsOverride.value = s.cols;
    gutterIn.value = s.gutter;
    marginIn.value = s.margin;
    borderColor.value = s.color;
    cutMarks.value = s.cutMarks;
    unitMm.value = s.mm;
    photos.value = restored;
    history.clear();
  } catch {
    /* corrupted or unavailable storage: start fresh */
  }
}

async function save(current: Photo[], meta: Saved): Promise<void> {
  for (const p of current) {
    if (!persistedBlobs.has(p.id)) {
      await set(blobKey(p.id), p.blob);
      persistedBlobs.add(p.id);
    }
  }
  const live = new Set(current.map((p) => p.id));
  for (const id of [...persistedBlobs]) {
    if (!live.has(id)) {
      await del(blobKey(id));
      persistedBlobs.delete(id);
    }
  }
  await set(META, meta);
}

/** Debounced autosave of the current collage. Returns a disposer. */
export function startAutosave(): () => void {
  let timer: number | undefined;
  const dispose = effect(() => {
    const current = photos.value;
    const meta: Saved = {
      photos: current.map((p) => ({
        id: p.id,
        w: p.w,
        h: p.h,
        rotation: p.rotation,
        placement: p.placement,
      })),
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
    timer = window.setTimeout(() => void save(current, meta).catch(() => undefined), 500);
  });
  return () => {
    dispose();
    clearTimeout(timer);
  };
}
