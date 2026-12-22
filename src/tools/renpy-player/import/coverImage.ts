// DOM step of covers: decode raster bytes with createImageBitmap only and downscale to <= 640 px.
import { sniffRaster } from './cover';

const MAX_WIDTH = 640;
const MAX_BYTES = 16 * 1024 * 1024;

/** A small WebP (or JPEG) of the image, or null when it is not a usable raster image. */
export async function resizeCover(src: Blob): Promise<Blob | null> {
  try {
    if (src.size === 0 || src.size > MAX_BYTES) return null;
    const head = new Uint8Array(await src.slice(0, 12).arrayBuffer());
    if (!sniffRaster(head)) return null;
    // The decoder scales while decoding, so a tiny file declaring a huge picture stays small.
    const bmp = await createImageBitmap(src, { resizeWidth: MAX_WIDTH, resizeQuality: 'high' });
    try {
      const scale = Math.min(1, MAX_WIDTH / bmp.width);
      const w = Math.max(1, Math.round(bmp.width * scale));
      const h = Math.max(1, Math.round(bmp.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(bmp, 0, 0, w, h);
      const toBlob = (type: string, q: number) =>
        new Promise<Blob | null>((res) => canvas.toBlob(res, type, q));
      const webp = await toBlob('image/webp', 0.85);
      return webp && webp.type === 'image/webp' ? webp : await toBlob('image/jpeg', 0.85);
    } finally {
      bmp.close();
    }
  } catch {
    return null;
  }
}
