// HEIC/HEIF input. Safari decodes HEIC natively, so this is only a fallback for browsers that
// can't (Chrome, Firefox, Edge): a WebAssembly decoder (libheif) loaded on demand in a worker.

import workerUrl from './heic.worker?worker&url';

const BRANDS = ['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1'];

/** True when the file header is an ISO-BMFF `ftyp` box with a HEIC/HEIF brand. */
export async function looksLikeHeic(file: Blob): Promise<boolean> {
  const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const text = (a: number, b: number) => String.fromCharCode(...head.slice(a, b));
  return head.length >= 12 && text(4, 8) === 'ftyp' && BRANDS.includes(text(8, 12));
}

/** Absolute URL of the built decoder worker, for "Download now" in the offline pane. */
export async function heicWorkerUrls(): Promise<string[]> {
  return [new URL(workerUrl, location.href).href];
}

let worker: Worker | null = null;
let idleTimer: number | undefined;
let nextId = 0;

function getWorker(): Worker {
  worker ??= new Worker(workerUrl, { type: 'module' });
  return worker;
}

/** Frees the decoder's memory a while after the last conversion. */
function scheduleRelease() {
  clearTimeout(idleTimer);
  idleTimer = window.setTimeout(() => {
    worker?.terminate();
    worker = null;
  }, 30_000);
}

interface Decoded {
  width: number;
  height: number;
  pixels: ArrayBuffer;
}

function decodeInWorker(buffer: ArrayBuffer): Promise<Decoded> {
  const w = getWorker();
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const onMessage = (e: MessageEvent) => {
      if (e.data.id !== id) return;
      w.removeEventListener('message', onMessage);
      w.removeEventListener('error', onError);
      if (e.data.error) reject(new Error(e.data.error));
      else resolve(e.data as Decoded);
    };
    const onError = () => {
      w.removeEventListener('message', onMessage);
      w.removeEventListener('error', onError);
      worker = null;
      reject(new Error('The HEIC decoder could not be loaded'));
    };
    w.addEventListener('message', onMessage);
    w.addEventListener('error', onError);
    w.postMessage({ id, buffer }, [buffer]);
  });
}

/** Converts a HEIC/HEIF file to a high-quality JPEG file. */
export async function heicToJpeg(file: File): Promise<File> {
  clearTimeout(idleTimer);
  try {
    const { width, height, pixels } = await decodeInWorker(await file.arrayBuffer());
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable');
    ctx.putImageData(new ImageData(new Uint8ClampedArray(pixels), width, height), 0, 0);
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.95));
    canvas.width = canvas.height = 0; // release the pixel buffer
    if (!blob) throw new Error('JPEG encoding failed');
    return new File([blob], file.name.replace(/\.(heic|heif)$/i, '') + '.jpg', {
      type: 'image/jpeg',
    });
  } finally {
    scheduleRelease();
  }
}
