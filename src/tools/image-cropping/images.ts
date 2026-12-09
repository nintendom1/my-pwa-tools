import { defaultPlacement } from './layout/fit';
import { photos, previews, selected, type Photo } from './state';

const PREVIEW_MAX = 1600;

export async function makePreview(blob: Blob, w: number, h: number): Promise<ImageBitmap> {
  const scale = Math.min(1, PREVIEW_MAX / Math.max(w, h));
  return createImageBitmap(blob, {
    imageOrientation: 'from-image',
    resizeWidth: Math.round(w * scale),
    resizeHeight: Math.round(h * scale),
    resizeQuality: 'high',
  });
}

export async function addFiles(files: FileList | File[]): Promise<number> {
  const added: Photo[] = [];
  let failed = 0;
  for (const file of Array.from(files)) {
    try {
      // Decode once to learn the oriented size, then keep only a small preview.
      const full = await createImageBitmap(file, { imageOrientation: 'from-image' });
      const { width: w, height: h } = full;
      full.close();
      const id = crypto.randomUUID();
      previews.set(id, await makePreview(file, w, h));
      added.push({ id, blob: file, w, h, placement: defaultPlacement() });
    } catch {
      failed++; // unsupported format (e.g. HEIC outside Safari)
    }
  }
  photos.value = [...photos.value, ...added];
  if (!selected.value && added[0]) selected.value = null;
  return failed;
}
