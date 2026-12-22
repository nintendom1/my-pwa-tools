/**
 * Pictures on cards. The card holds only ids and the size; the files live in IndexedDB, next to
 * the boards, so they work signed out and offline and "Clear" removes them.
 */
import { delMany, get, getMany, keys, set, setMany } from 'idb-keyval';
import { accessToken, BACKEND_SITE, connect, session } from '../account/client';
import { archivedBoards, boards, cardsOf, newId } from './store';
import type { CardImage } from './model/types';

export type PictureSize = 'thumb' | 'full';
const FULL = 'boards/image/';
const THUMB = 'boards/thumb/';
const keyOf = (id: string, size: PictureSize) => (size === 'full' ? FULL : THUMB) + id;

const MAX_SIDE = { full: 1600, thumb: 480 };

/** Scales down to fit, never up. */
export function fit(w: number, h: number, side: number): { w: number; h: number } {
  const scale = Math.min(1, side / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * scale)), h: Math.max(1, Math.round(h * scale)) };
}

export const isPicture = (file: File): boolean =>
  file.type.startsWith('image/') || /\.hei[cf]$/i.test(file.name);

/** Upright, whatever way the camera was held. */
const decode = (file: Blob) => createImageBitmap(file, { imageOrientation: 'from-image' });

async function open(file: File): Promise<ImageBitmap> {
  try {
    return await decode(file); // Safari reads HEIC by itself
  } catch {
    const heic = await import('../tools/image-cropping/heic/heic');
    if (!(await heic.looksLikeHeic(file))) throw new Error("That picture can't be read");
    try {
      return await decode(await heic.heicToJpeg(file));
    } catch (e) {
      throw new Error(
        String(e).includes('could not be loaded')
          ? 'The first HEIC picture needs a connection'
          : "That picture can't be read",
        { cause: e },
      );
    }
  }
}

function draw(source: ImageBitmap | HTMLCanvasElement, side: number): HTMLCanvasElement {
  const { w, h } = fit(source.width, source.height, side);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff'; // JPEG has no transparency, and black would be a surprise
  ctx.fillRect(0, 0, w, h);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, w, h);
  return canvas;
}

const jpeg = (canvas: HTMLCanvasElement) =>
  new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("That picture can't be read"))),
      'image/jpeg',
      0.86,
    ),
  );

/** Shrinks a picture and keeps it on this device. An error's message can be shown as it is. */
export async function addPicture(file: File): Promise<CardImage> {
  const source = await open(file);
  const full = draw(source, MAX_SIDE.full);
  source.close();
  const blobs = [await jpeg(full), await jpeg(draw(full, MAX_SIDE.thumb))] as const;
  const id = newId();
  try {
    await setMany([
      [keyOf(id, 'full'), blobs[0]],
      [keyOf(id, 'thumb'), blobs[1]],
    ]);
  } catch (e) {
    throw new Error("There's no room for the picture on this device", { cause: e });
  }
  return { id, w: full.width, h: full.height };
}

/** Object URLs by key. They stay for the visit: the browser keeps the files on disk. */
const urls = new Map<string, Promise<string | null>>();

/**
 * An address for `<img>`: this device's copy, or else the server's, which is then kept here. Null
 * if there is neither, such as offline or before the other device has sent it.
 */
export function imageUrl(image: CardImage, size: PictureSize): Promise<string | null> {
  const key = keyOf(image.id, size);
  const known = urls.get(key);
  if (known) return known;
  const url = (async () => {
    const blob =
      (await get<Blob>(key)) ?? (await download(size === 'full' ? image.file : image.thumb, key));
    return blob && URL.createObjectURL(blob);
  })()
    .catch(() => null)
    .then((found) => {
      if (!found) urls.delete(key); // worth another try later
      return found;
    });
  urls.set(key, url);
  return url;
}

async function download(storageId: string | undefined, key: string): Promise<Blob | null> {
  if (!storageId || session.value !== 'in') return null;
  const ask = async (refresh: boolean) =>
    fetch(`${BACKEND_SITE}/files/${storageId}`, {
      headers: { Authorization: `Bearer ${await accessToken(refresh)}` },
    });
  let response = await ask(false);
  if (response.status === 401) response = await ask(true); // the token had just run out
  if (!response.ok) return null;
  const blob = await response.blob();
  // Signed out meanwhile: this device's copies were just erased, so don't leave a new one.
  if (session.peek() !== 'in') return null;
  await set(key, blob).catch(() => undefined); // no room: still show it
  return blob;
}

const UPLOAD_MS = 60_000;
/**
 * For sync: sends both files and returns their storage ids for the card. Null if this device has
 * no copy, because the picture was removed again. Throws if it should be tried again.
 */
export async function uploadImage(id: string): Promise<{ file: string; thumb: string } | null> {
  const [full, small] = await getMany<Blob>([keyOf(id, 'full'), keyOf(id, 'thumb')]);
  if (!full || !small) return null;
  const [client, { api }] = await Promise.all([connect(), import('../../convex/_generated/api')]);
  // The connection never answers once it is closed, as when the app is hidden.
  const late = new Promise<never>((_, reject) =>
    setTimeout(() => reject(new Error('Upload timed out')), UPLOAD_MS),
  );
  const send = async (blob: Blob): Promise<string> => {
    const response = await fetch(await client.mutation(api.files.uploadUrl, {}), {
      method: 'POST',
      headers: { 'Content-Type': blob.type },
      body: blob,
    });
    if (!response.ok) throw new Error(`Upload failed (${response.status})`);
    return ((await response.json()) as { storageId: string }).storageId;
  };
  const [file, thumb] = await Promise.race([Promise.all([send(full), send(small)]), late]);
  return { file, thumb };
}

/** Which stored files belong to no card any more. */
export function unused(stored: IDBValidKey[], used: Set<string>): string[] {
  return stored.filter(
    (key): key is string =>
      typeof key === 'string' &&
      (key.startsWith(FULL) || key.startsWith(THUMB)) &&
      !used.has(key.slice(key.lastIndexOf('/') + 1)),
  );
}

const SETTLE_MS = 5000;
let swept = false;
/** Once a visit: deletes the files of pictures and cards that are gone, wherever that happened. */
export async function sweep(): Promise<void> {
  if (swept) return;
  swept = true;
  const stored = await keys();
  // A picture is stored just before its card says so, maybe in another tab. Give it time.
  await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
  const all = [...boards.value, ...archivedBoards.value];
  if (!all.length) return; // nothing loaded is not a reason to delete everything
  const cards = all.flatMap((b) => cardsOf(b.uid));
  await delMany(unused(stored, new Set(cards.flatMap((c) => c.images.map((i) => i.id)))));
}
