import { defaultPlacement } from './layout/fit';
import { moveToIndex, swapById } from './layout/order';
import { nextRotation } from './layout/rotate';
import { isImageFile, makePreview, readPhoto } from './images';
import {
  DEFAULTS,
  borderColor,
  colsOverride,
  confirmRequest,
  cutMarks,
  gutterIn,
  history,
  landscape,
  marginIn,
  notice,
  rowsOverride,
  sheetKind,
  unitMm,
  photos,
  previews,
  previewTick,
  selected,
  toast,
  type Photo,
} from './state';

let toastTimer: number | undefined;
export function showToast(message: string, actionLabel?: string, run?: () => void): void {
  clearTimeout(toastTimer);
  toast.value = { message, actionLabel, run };
  toastTimer = window.setTimeout(() => (toast.value = null), 5000);
}

const closePreview = (id: string) => {
  previews.get(id)?.close();
  previews.delete(id);
};

/** Regenerates previews for photos that came back via undo/redo. */
async function ensurePreviews(): Promise<void> {
  for (const p of photos.value) {
    if (previews.has(p.id)) continue;
    const bmp = await makePreview(p.blob, p.w, p.h);
    if (photos.value.some((q) => q.id === p.id) && !previews.has(p.id)) {
      previews.set(p.id, bmp);
      previewTick.value++;
    } else bmp.close();
  }
}

/** Shows the confirm dialog and resolves with the user's answer. */
export function askConfirm(
  opts: Omit<NonNullable<typeof confirmRequest.value>, 'resolve'>,
): Promise<{ ok: boolean; checked: boolean }> {
  return new Promise((resolve) => {
    confirmRequest.value?.resolve({ ok: false, checked: false }); // supersede any open dialog
    confirmRequest.value = { ...opts, resolve };
  });
}

/** Restores every sheet/grid/spacing setting; optionally removes all photos (undoable). */
export function resetToDefaults(clearPhotos: boolean): void {
  sheetKind.value = DEFAULTS.sheetKind;
  landscape.value = DEFAULTS.landscape;
  rowsOverride.value = DEFAULTS.rows;
  colsOverride.value = DEFAULTS.cols;
  gutterIn.value = DEFAULTS.gutterIn;
  marginIn.value = DEFAULTS.marginIn;
  borderColor.value = DEFAULTS.borderColor;
  cutMarks.value = DEFAULTS.cutMarks;
  unitMm.value = DEFAULTS.unitMm;
  if (clearPhotos && photos.value.length) {
    history.record();
    for (const p of photos.value) closePreview(p.id);
    photos.value = [];
    selected.value = null;
    showToast('Photos removed', 'Undo', undo);
  }
}

export function undo(): void {
  if (!history.undo()) return;
  selected.value = null;
  toast.value = null;
  void ensurePreviews();
}

export function redo(): void {
  if (!history.redo()) return;
  selected.value = null;
  void ensurePreviews();
}

/** Starts a reframe edit; call once per gesture so a whole pan or pinch is one undo step. */
export const beginEdit = (): void => history.record();

/** Live update without recording history (use inside a gesture after beginEdit). */
export function patchPhoto(id: string, patch: Partial<Photo>): void {
  photos.value = photos.value.map((p) => (p.id === id ? { ...p, ...patch } : p));
}

/** Recorded update (one undo step). */
export function editPhoto(id: string, patch: Partial<Photo>): void {
  history.record();
  patchPhoto(id, patch);
}

export function swapPhotos(a: string, b: string): void {
  const next = swapById(photos.value, a, b);
  if (next === photos.value) return;
  history.record();
  photos.value = next;
}

export function movePhoto(id: string, toIndex: number): void {
  history.record();
  photos.value = moveToIndex(photos.value, id, toIndex);
}

export function removePhoto(id: string): void {
  history.record();
  closePreview(id);
  photos.value = photos.value.filter((p) => p.id !== id);
  if (selected.value === id) selected.value = null;
  showToast('Photo removed', 'Undo', undo);
}

export function rotatePhoto(id: string): void {
  const p = photos.value.find((q) => q.id === id);
  if (!p) return;
  // Pan/zoom are in the rotated frame, so a rotation starts that photo's framing fresh.
  editPhoto(id, {
    rotation: nextRotation(p.rotation),
    placement: { ...defaultPlacement(), mode: p.placement.mode },
  });
}

export async function replacePhoto(id: string, file: File): Promise<void> {
  const r = await readPhoto(file);
  if (!r) {
    notice.value = 'That file could not be read (try JPEG/PNG).';
    return;
  }
  const i = photos.value.findIndex((p) => p.id === id);
  if (i < 0) return r.preview.close();
  history.record();
  closePreview(id);
  previews.set(r.photo.id, r.preview);
  const next = [...photos.value];
  next[i] = r.photo;
  photos.value = next;
  previewTick.value++;
  notice.value = '';
}

/** Adds image files at the end, one at a time so memory stays flat. */
export async function intakeFiles(files: Iterable<File>): Promise<void> {
  const list = [...files].filter(isImageFile);
  if (!list.length) {
    notice.value = 'No images found in what you added.';
    return;
  }
  let failed = 0;
  let recorded = false;
  for (const [i, file] of list.entries()) {
    if (list.length > 1) notice.value = `Adding ${i + 1} of ${list.length}…`;
    const r = await readPhoto(file);
    if (!r) {
      failed++;
      continue;
    }
    if (!recorded) {
      history.record(); // one undo step for the whole batch
      recorded = true;
    }
    previews.set(r.photo.id, r.preview);
    photos.value = [...photos.value, r.photo];
  }
  notice.value = failed ? `${failed} file(s) could not be read (try JPEG/PNG).` : '';
}

/** Opens the system photo picker. */
export function pickPhotos(): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*,.heic,.heif';
  input.multiple = true;
  input.onchange = () => {
    if (input.files?.length) void intakeFiles(Array.from(input.files));
  };
  input.click();
}
