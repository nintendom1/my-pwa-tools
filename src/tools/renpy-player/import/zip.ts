// Pure ZIP reader: central directory only (via Blob.slice), entries inflated on demand with the
// standard DecompressionStream. Never reads a whole archive into memory, never trusts a name.
import type { ImportErrorCode } from '../types';

export class ZipError extends Error {
  constructor(
    readonly code: ImportErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export interface ZipLimits {
  maxEntries: number;
  /** Sum of declared uncompressed sizes. */
  maxTotalBytes: number;
  /** Largest allowed declared uncompressed/compressed ratio for an entry bigger than 1 MiB. */
  maxRatio: number;
  maxCentralDirBytes: number;
}

export const DEFAULT_LIMITS: ZipLimits = {
  maxEntries: 50_000,
  maxTotalBytes: 2 * 1024 ** 3,
  maxRatio: 1000,
  maxCentralDirBytes: 32 * 1024 ** 2,
};

export interface ZipEntry {
  name: string;
  method: 0 | 8;
  compressedSize: number;
  size: number;
  /** Offset of the local file header. */
  offset: number;
  isDirectory: boolean;
}

const SIG_EOCD = 0x06054b50;
const SIG_EOCD64_LOCATOR = 0x07064b50;
const SIG_EOCD64 = 0x06064b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_LOCAL = 0x04034b50;

/** True for a relative path with no traversal, drive letter, backslash or control characters. */
export function isSafePath(name: string): boolean {
  if (name.length === 0 || name.length > 1024) return false;
  if (name.startsWith('/') || name.includes('\\') || /^[A-Za-z]:/.test(name)) return false;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f]/.test(name)) return false;
  return !name
    .split('/')
    .some((part, i, all) => part === '..' || (part === '' && i < all.length - 1));
}

const u64 = (v: DataView, at: number) =>
  v.getUint32(at, true) + v.getUint32(at + 4, true) * 2 ** 32;

async function bytes(blob: Blob, start: number, end: number): Promise<DataView> {
  const buf = await blob.slice(start, end).arrayBuffer();
  if (buf.byteLength !== end - start) throw new ZipError('malformed', 'The archive is truncated.');
  return new DataView(buf);
}

/** Lists the archive's entries and validates every name and size. Throws ZipError. */
export async function readZipEntries(
  blob: Blob,
  limits: ZipLimits = DEFAULT_LIMITS,
): Promise<ZipEntry[]> {
  const total = blob.size;
  if (total < 22) throw new ZipError('not-a-zip', 'This file is not a ZIP archive.');
  const tailStart = Math.max(0, total - 22 - 0xffff);
  const tail = await bytes(blob, tailStart, total);
  let eocd = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--) {
    if (tail.getUint32(i, true) === SIG_EOCD) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new ZipError('not-a-zip', 'This file is not a ZIP archive.');

  let count = tail.getUint16(eocd + 10, true);
  let cdSize = tail.getUint32(eocd + 12, true);
  let cdOffset = tail.getUint32(eocd + 16, true);
  if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    const loc = eocd - 20;
    if (loc < 0 || tail.getUint32(loc, true) !== SIG_EOCD64_LOCATOR)
      throw new ZipError('malformed', 'The archive is truncated.');
    const at = u64(tail, loc + 8);
    const z = await bytes(blob, at, at + 56);
    if (z.getUint32(0, true) !== SIG_EOCD64) throw new ZipError('malformed', 'Bad ZIP64 record.');
    count = u64(z, 32);
    cdSize = u64(z, 40);
    cdOffset = u64(z, 48);
  }

  if (count > limits.maxEntries)
    throw new ZipError('too-many-entries', `The archive has more than ${limits.maxEntries} files.`);
  if (cdSize > limits.maxCentralDirBytes || cdOffset + cdSize > total)
    throw new ZipError('malformed', 'The archive directory is invalid or truncated.');

  const cd = await bytes(blob, cdOffset, cdOffset + cdSize);
  const decoder = new TextDecoder('utf-8', { fatal: false });
  const entries: ZipEntry[] = [];
  const seen = new Set<string>();
  let pos = 0;
  let totalSize = 0;
  for (let n = 0; n < count; n++) {
    if (pos + 46 > cd.byteLength || cd.getUint32(pos, true) !== SIG_CENTRAL)
      throw new ZipError('malformed', 'The archive directory is damaged.');
    const flags = cd.getUint16(pos + 8, true);
    const method = cd.getUint16(pos + 10, true);
    let compressedSize = cd.getUint32(pos + 20, true);
    let size = cd.getUint32(pos + 24, true);
    const nameLen = cd.getUint16(pos + 28, true);
    const extraLen = cd.getUint16(pos + 30, true);
    const commentLen = cd.getUint16(pos + 32, true);
    let offset = cd.getUint32(pos + 42, true);
    const next = pos + 46 + nameLen + extraLen + commentLen;
    if (next > cd.byteLength) throw new ZipError('malformed', 'The archive directory is damaged.');
    const name = decoder.decode(new Uint8Array(cd.buffer, pos + 46, nameLen));
    if (flags & 1) throw new ZipError('malformed', 'Encrypted archives are not supported.');

    // ZIP64 extra field (id 1): the 32-bit fields that read 0xFFFFFFFF, in this order.
    let ex = pos + 46 + nameLen;
    const exEnd = ex + extraLen;
    while (ex + 4 <= exEnd) {
      const id = cd.getUint16(ex, true);
      const len = cd.getUint16(ex + 2, true);
      if (id === 1) {
        let p = ex + 4;
        if (size === 0xffffffff && p + 8 <= exEnd) {
          size = u64(cd, p);
          p += 8;
        }
        if (compressedSize === 0xffffffff && p + 8 <= exEnd) {
          compressedSize = u64(cd, p);
          p += 8;
        }
        if (offset === 0xffffffff && p + 8 <= exEnd) offset = u64(cd, p);
      }
      ex += 4 + len;
    }

    const isDirectory = name.endsWith('/');
    if (!isSafePath(name))
      throw new ZipError(
        'unsafe-path',
        `The archive contains an unsafe path: ${name.slice(0, 80)}`,
      );
    if (seen.has(name))
      throw new ZipError('duplicate-entry', `The archive lists "${name.slice(0, 80)}" twice.`);
    seen.add(name);
    if (method !== 0 && method !== 8)
      throw new ZipError('malformed', 'The archive uses an unsupported compression method.');
    if (offset + compressedSize > cdOffset)
      throw new ZipError('malformed', 'The archive is truncated.');
    if (method === 0 && size !== compressedSize)
      throw new ZipError('malformed', 'The archive is damaged.');
    totalSize += size;
    if (
      totalSize > limits.maxTotalBytes ||
      (size > 1024 ** 2 && size / Math.max(compressedSize, 1) > limits.maxRatio)
    )
      throw new ZipError('too-large-expansion', 'The archive would expand to an unsafe size.');
    entries.push({ name, method, compressedSize, size, offset, isDirectory });
    pos = next;
  }
  return entries;
}

/** A stream of the entry's uncompressed bytes. Throws ZipError if the local header is bad. */
export async function openEntry(blob: Blob, entry: ZipEntry): Promise<ReadableStream<Uint8Array>> {
  const head = await bytes(blob, entry.offset, entry.offset + 30);
  if (head.getUint32(0, true) !== SIG_LOCAL) throw new ZipError('malformed', 'Bad file header.');
  const start = entry.offset + 30 + head.getUint16(26, true) + head.getUint16(28, true);
  const raw = blob.slice(start, start + entry.compressedSize);
  if (raw.size !== entry.compressedSize)
    throw new ZipError('malformed', 'The archive is truncated.');
  const stream = raw.stream();
  const inflated =
    entry.method === 0 ? stream : stream.pipeThrough(new DecompressionStream('deflate-raw'));
  // Cap the output at the declared size so a lying header cannot expand further.
  let seen = 0;
  return inflated.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        seen += chunk.byteLength;
        if (seen > entry.size)
          throw new ZipError('too-large-expansion', 'Entry larger than declared.');
        controller.enqueue(chunk);
      },
      flush() {
        if (seen !== entry.size) throw new ZipError('malformed', 'Entry shorter than declared.');
      },
    }),
  );
}

export async function readEntryBlob(blob: Blob, entry: ZipEntry): Promise<Blob> {
  try {
    return await new Response(await openEntry(blob, entry)).blob();
  } catch (e) {
    if (e instanceof ZipError) throw e;
    throw new ZipError('malformed', 'The archive is damaged.');
  }
}

export async function readEntryText(blob: Blob, entry: ZipEntry): Promise<string> {
  return (await readEntryBlob(blob, entry)).text();
}
