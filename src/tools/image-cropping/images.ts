import { defaultPlacement } from './layout/fit';
import { heicToJpeg, looksLikeHeic } from './heic/heic';
import { heicDecoderMissing, notice, type Photo } from './state';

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

const previewSize = (w: number, h: number) => {
  const scale = Math.min(1, PREVIEW_MAX / Math.max(w, h));
  return { w: Math.round(w * scale), h: Math.round(h * scale) };
};

/** Preview straight from a file; used when restoring or regenerating after undo. */
export function makePreview(blob: Blob, w: number, h: number): Promise<ImageBitmap> {
  return decode(blob, previewSize(w, h));
}

export const isImageFile = (f: File) =>
  f.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|avif|heic|heif)$/i.test(f.name);

/** Decodes the file once and derives the preview from that bitmap. Null if unreadable. */
export async function readPhoto(
  file: File,
): Promise<{ photo: Photo; preview: ImageBitmap } | null> {
  try {
    heicDecoderMissing.value = false;
    let source: File = file;
    let full: ImageBitmap;
    try {
      full = await decode(file); // Safari and iOS decode HEIC natively
    } catch (err) {
      if (!(await looksLikeHeic(file))) throw err;
      notice.value = 'Converting HEIC… (the first time also downloads the decoder)';
      try {
        source = await heicToJpeg(file);
      } catch (e) {
        // Offline without the decoder cached: let the notice offer "Download now" instead.
        if ((e as Error).message.includes('could not be loaded')) {
          heicDecoderMissing.value = true;
          notice.value = 'This photo needs the HEIC decoder, which is not downloaded yet.';
        }
        throw e;
      }
      full = await decode(source);
    }
    const { width: w, height: h } = full;
    const size = previewSize(w, h);
    let preview = full;
    if (size.w < w) {
      try {
        preview = await createImageBitmap(full, {
          resizeWidth: size.w,
          resizeHeight: size.h,
          resizeQuality: 'high',
        });
        full.close();
      } catch {
        /* keep the full-size bitmap as the preview */
      }
    }
    return {
      photo: {
        id: crypto.randomUUID(),
        blob: source,
        w,
        h,
        rotation: 0,
        placement: defaultPlacement(),
      },
      preview,
    };
  } catch {
    return null; // unsupported or corrupt file
  }
}
