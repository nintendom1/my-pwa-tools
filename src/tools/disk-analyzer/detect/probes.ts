// Pure parsers for the small bits of file content the analyzer reads (headers only, never
// whole large files). Kept free of I/O so they are trivial to unit-test.

export interface ZipEntry {
  name: string;
  size: number;
}

/** Parses a .zip central directory from the last bytes of the file. Null if unreadable / zip64. */
export function parseZipTail(tail: Uint8Array): ZipEntry[] | null {
  const dv = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
  let eocd = -1;
  for (let i = tail.length - 22; i >= 0; i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return null;
  const count = dv.getUint16(eocd + 10, true);
  const cdSize = dv.getUint32(eocd + 12, true);
  const cdOffset = dv.getUint32(eocd + 16, true);
  if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) return null; // zip64
  // The central directory sits right before the EOCD record.
  let p = eocd - cdSize;
  if (p < 0) return null;
  const out: ZipEntry[] = [];
  const dec = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (p + 46 > tail.length || dv.getUint32(p, true) !== 0x02014b50) return null;
    const size = dv.getUint32(p + 24, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const name = dec.decode(tail.subarray(p + 46, p + 46 + nameLen));
    if (!name.endsWith('/')) out.push({ name, size });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

export interface SafetensorsInfo {
  tensors: number;
  params: number;
  dtypes: string[];
  metadata?: Record<string, string>;
}

/** Reads the JSON header of a .safetensors file: `u64 length` followed by that many JSON bytes. */
export function parseSafetensorsHeader(head: Uint8Array): { headerLen: number } | null {
  if (head.length < 8) return null;
  const dv = new DataView(head.buffer, head.byteOffset, head.byteLength);
  const lo = dv.getUint32(0, true);
  const hi = dv.getUint32(4, true);
  if (hi !== 0 || lo === 0 || lo > 32 * 1024 * 1024) return null;
  return { headerLen: lo };
}

export function summarizeSafetensors(json: string): SafetensorsInfo | null {
  try {
    const h = JSON.parse(json) as Record<
      string,
      { dtype?: string; shape?: number[] } | Record<string, string>
    >;
    let params = 0;
    let tensors = 0;
    const dtypes = new Set<string>();
    let metadata: Record<string, string> | undefined;
    for (const [k, v] of Object.entries(h)) {
      if (k === '__metadata__') {
        metadata = v as Record<string, string>;
        continue;
      }
      const t = v as { dtype?: string; shape?: number[] };
      if (!t.shape || !t.dtype) continue;
      tensors++;
      dtypes.add(t.dtype);
      params += t.shape.reduce((a, b) => a * b, 1);
    }
    return tensors ? { tensors, params, dtypes: [...dtypes], metadata } : null;
  } catch {
    return null;
  }
}

export interface ModelNameInfo {
  /** Name without quantization / extension, lower-cased: groups quantizations of one model. */
  family: string;
  params?: string;
  quant?: string;
}

const QUANT =
  /(?:^|[-_.\s])((?:IQ|Q)\d(?:_[A-Z0-9]+)*|F16|F32|BF16|FP16|FP8|INT[48])(?=$|[-_.\s])/i;
const PARAMS = /(?:^|[-_.\s])(\d+(?:\.\d+)?)\s?([bBmM])(?=$|[-_.\s])/;

/** Derives model facts from a file name (the header magic is checked separately). */
export function parseModelName(fileName: string): ModelNameInfo {
  const stem = fileName.replace(/\.[^.]+$/, '');
  const q = stem.match(QUANT);
  const pr = stem.match(PARAMS);
  const family = stem
    .replace(QUANT, '')
    .replace(/[-_.\s]+$/g, '')
    .toLowerCase();
  return {
    family,
    quant: q?.[1]?.toUpperCase(),
    params: pr ? `${pr[1]}${pr[2]!.toUpperCase()}` : undefined,
  };
}

/** Timestamp (ms) of the last line of a `.git/logs/HEAD` reflog, or null. */
export function lastCommitFromReflog(text: string): number | null {
  const lines = text.split('\n').filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    const m = lines[i]!.match(/> (\d{9,11}) [+-]\d{4}/);
    if (m) return Number(m[1]) * 1000;
  }
  return null;
}
