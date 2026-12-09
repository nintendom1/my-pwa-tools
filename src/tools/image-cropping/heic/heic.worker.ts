/// <reference lib="webworker" />
// Decodes the first image of a HEIC/HEIF file to RGBA pixels off the main thread.
import libheifFactory from 'libheif-js/libheif-wasm/libheif-bundle.mjs';

let ready: ReturnType<typeof libheifFactory> | null = null;

self.onmessage = async (e: MessageEvent<{ id: number; buffer: ArrayBuffer }>) => {
  const { id, buffer } = e.data;
  try {
    ready ??= libheifFactory();
    const libheif = await ready;
    const image = new libheif.HeifDecoder().decode(buffer)[0];
    if (!image) throw new Error('No image found in HEIC file');
    const width = image.get_width();
    const height = image.get_height();
    const out = await new Promise<{ data: Uint8ClampedArray }>((resolve, reject) =>
      image.display({ data: new Uint8ClampedArray(width * height * 4), width, height }, (r) =>
        r ? resolve(r) : reject(new Error('HEIC decode failed')),
      ),
    );
    const pixels = out.data.buffer as ArrayBuffer;
    (self as DedicatedWorkerGlobalScope).postMessage({ id, width, height, pixels }, [pixels]);
  } catch (err) {
    (self as DedicatedWorkerGlobalScope).postMessage({ id, error: (err as Error).message });
  }
};
