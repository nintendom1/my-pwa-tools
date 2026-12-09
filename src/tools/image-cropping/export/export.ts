import {
  photos,
  sheet,
  rects,
  grid,
  marginIn,
  gutterIn,
  borderColor,
  cutMarks,
  sheetKind,
  landscape,
} from '../state';
import { renderSheet } from './render';
import { encodeUnderCap, setJpegDpi } from './jpeg';

export const EXPORT_DPI = 300;

export async function exportJpeg(): Promise<File> {
  const s = sheet.value;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(s.w * EXPORT_DPI);
  canvas.height = Math.round(s.h * EXPORT_DPI);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');

  const bitmaps: ImageBitmap[] = [];
  try {
    const items = [];
    for (const p of photos.value) {
      const bmp = await createImageBitmap(p.blob, { imageOrientation: 'from-image' });
      bitmaps.push(bmp);
      items.push({ source: bmp, w: p.w, h: p.h, placement: p.placement });
    }
    renderSheet(
      ctx,
      {
        sheet: s,
        rects: rects.value,
        rows: grid.value.rows,
        cols: grid.value.cols,
        margin: marginIn.value,
        gutter: gutterIn.value,
        color: borderColor.value,
        cutMarks: cutMarks.value,
        items,
      },
      EXPORT_DPI,
    );
  } finally {
    bitmaps.forEach((b) => b.close());
  }

  const { bytes } = await encodeUnderCap(async (q) => {
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', q));
    if (!blob) throw new Error('JPEG encoding failed');
    return setJpegDpi(new Uint8Array(await blob.arrayBuffer()), EXPORT_DPI);
  });
  const name = `collage-${sheetKind.value}${landscape.value ? '-landscape' : ''}.jpg`;
  return new File([bytes as BlobPart], name, { type: 'image/jpeg' });
}

/** Share sheet on iOS (Save Image to Photos); download elsewhere. */
export async function saveFile(file: File): Promise<void> {
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (e) {
      if ((e as DOMException).name === 'AbortError') return;
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
