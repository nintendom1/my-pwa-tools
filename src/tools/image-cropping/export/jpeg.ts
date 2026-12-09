export const MAX_BYTES = 5 * 1024 * 1024;
const QUALITIES = [0.92, 0.88, 0.84, 0.8];

/** Set JFIF density to `dpi` (inserting an APP0 segment if the encoder omitted it). */
export function setJpegDpi(src: Uint8Array, dpi: number): Uint8Array {
  const seg = [
    0xff,
    0xe0,
    0,
    16,
    0x4a,
    0x46,
    0x49,
    0x46,
    0,
    1,
    1,
    1,
    dpi >> 8,
    dpi & 255,
    dpi >> 8,
    dpi & 255,
    0,
    0,
  ];
  const hasJfif = src[2] === 0xff && src[3] === 0xe0 && src[6] === 0x4a && src[7] === 0x46;
  if (hasJfif) {
    const out = src.slice();
    // JFIF APP0 layout: version at 11-12, units at 13, X density at 14-15, Y density at 16-17.
    out[13] = 1; // units: dots per inch
    out[14] = dpi >> 8;
    out[15] = dpi & 255;
    out[16] = dpi >> 8;
    out[17] = dpi & 255;
    return out;
  }
  const out = new Uint8Array(src.length + seg.length);
  out.set(src.subarray(0, 2), 0);
  out.set(seg, 2);
  out.set(src.subarray(2), 2 + seg.length);
  return out;
}

/** Encode at decreasing quality until the file fits under `cap` bytes. */
export async function encodeUnderCap(
  encode: (quality: number) => Promise<Uint8Array>,
  cap = MAX_BYTES,
): Promise<{ bytes: Uint8Array; quality: number }> {
  let last: { bytes: Uint8Array; quality: number } = { bytes: new Uint8Array(), quality: 0.92 };
  for (const quality of QUALITIES) {
    last = { bytes: await encode(quality), quality };
    if (last.bytes.length <= cap) break;
  }
  return last;
}
