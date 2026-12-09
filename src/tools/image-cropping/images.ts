import { defaultPlacement } from './layout/fit';
import { photos, previews, type Photo } from './state';

const PREVIEW_MAX = 1600;

/** Decode with EXIF orientation applied; falls back for browsers that reject the options. */
export async function decode(blob: Blob, size?: { w: number; h: number }): Promise<ImageBitmap> {
  if (size) {
    try {
      return await createImageBitmap(blob, {
        imageOrientation: 'from-image',
        resizeWidth: size.w,
        resizeHeight: size.h,
        resizeQuality: 'high',
      });
    } catch {
      /* try without resize */
    }
  }
  try {
    return await createImageBitmap(blob, { imageOrientation: 'from-image' });
  } catch {
    return createImageBitmap(blob);
  }
}

export async function makePreview(blob: Blob, w: number, h: number): Promise<ImageBitmap> {
  const scale = Math.min(1, PREVIEW_MAX / Math.max(w, h));
  return decode(blob, { w: Math.round(w * scale), h: Math.round(h * scale) });
}

export async function addFiles(files: FileList | File[]): Promise<number> {
  const added: Photo[] = [];
  let failed = 0;
  for (const file of Array.from(files)) {
    try {
      // Decode once to learn the oriented size, then keep only a small preview.
      const full = await decode(file);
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
  return failed;
}
