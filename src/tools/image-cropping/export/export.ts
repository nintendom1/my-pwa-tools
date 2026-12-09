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
import { drawBackground, drawCutMarks, drawItem, type RenderInput } from './render';
import { decode } from '../images';
import { encodeUnderCap, setJpegDpi } from './jpeg';

export const EXPORT_DPI = 300;

export async function exportJpeg(): Promise<File> {
  const s = sheet.value;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(s.w * EXPORT_DPI);
  canvas.height = Math.round(s.h * EXPORT_DPI);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');

  const input = {
    sheet: s,
    rects: rects.value,
    rows: grid.value.rows,
    cols: grid.value.cols,
    margin: marginIn.value,
    gutter: gutterIn.value,
    color: borderColor.value,
    cutMarks: cutMarks.value,
    items: [] as RenderInput['items'],
  };
  drawBackground(ctx, input, EXPORT_DPI);
  // Decode one original at a time so memory stays flat even with many 12MP photos.
  for (const [i, p] of photos.value.entries()) {
    const bmp = await decode(p.blob);
    try {
      drawItem(
        ctx,
        input,
        i,
        { source: bmp, w: p.w, h: p.h, rotation: p.rotation, placement: p.placement },
        EXPORT_DPI,
      );
    } finally {
      bmp.close();
    }
  }
  drawCutMarks(ctx, input, EXPORT_DPI);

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
