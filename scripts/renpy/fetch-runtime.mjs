/* global fetch, URL */
// Downloads the pinned Ren'Py web runtime (scripts/renpy/runtime.lock.json), verifies size and
// SHA-256, and unpacks only the allow-listed files plus LICENSE.txt to vendor/renpy-web/.
// Refuses on any mismatch and leaves nothing behind. Idempotent: does nothing if already complete.
// Usage: node scripts/renpy/fetch-runtime.mjs
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';

const here = dirname(fileURLToPath(import.meta.url));
const lock = JSON.parse(readFileSync(join(here, 'runtime.lock.json'), 'utf8'));
const root = join(here, '..', '..');
const target = join(root, 'vendor', 'renpy-web');
const marker = join(target, '.sha256');
const wanted = [...lock.files, 'LICENSE.txt'];

const fail = (msg) => {
  console.error(`FAIL: ${msg}`);
  process.exit(1);
};

if (
  existsSync(marker) &&
  readFileSync(marker, 'utf8').trim() === lock.sha256 &&
  wanted.every((f) => existsSync(join(target, f)))
) {
  console.log(`ok renpy ${lock.version} already in vendor/renpy-web`);
  process.exit(0);
}

if (new URL(lock.url).host !== 'www.renpy.org') fail('lock url is not on www.renpy.org');
const res = await fetch(lock.url);
if (!res.ok) fail(`${lock.url} -> ${res.status}`);
const zip = Buffer.from(await res.arrayBuffer());
if (zip.length !== lock.size) fail(`size ${zip.length} != pinned ${lock.size}`);
const sum = createHash('sha256').update(zip).digest('hex');
if (sum !== lock.sha256) fail(`sha256 ${sum} != pinned ${lock.sha256}`);

// Minimal ZIP reader (central directory); the archive is already verified against the pin.
const eocd = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
if (eocd < 0) fail('not a zip');
const count = zip.readUInt16LE(eocd + 10);
let p = zip.readUInt32LE(eocd + 16);
const entries = new Map();
for (let i = 0; i < count; i++) {
  if (zip.readUInt32LE(p) !== 0x02014b50) fail('bad central directory');
  const method = zip.readUInt16LE(p + 10);
  const csize = zip.readUInt32LE(p + 20);
  const nlen = zip.readUInt16LE(p + 28);
  const elen = zip.readUInt16LE(p + 30);
  const clen = zip.readUInt16LE(p + 32);
  const off = zip.readUInt32LE(p + 42);
  entries.set(zip.toString('utf8', p + 46, p + 46 + nlen), { method, csize, off });
  p += 46 + nlen + elen + clen;
}

const staging = `${target}.tmp`;
rmSync(staging, { recursive: true, force: true });
mkdirSync(staging, { recursive: true });
try {
  for (const f of lock.files) {
    const e = entries.get(lock.zipRoot + f);
    if (!e) fail(`${lock.zipRoot + f} missing from the archive`);
    const start = e.off + 30 + zip.readUInt16LE(e.off + 26) + zip.readUInt16LE(e.off + 28);
    const raw = zip.subarray(start, start + e.csize);
    const data = e.method === 0 ? raw : e.method === 8 ? inflateRawSync(raw) : fail('compression');
    writeFileSync(join(staging, f), data);
  }
  writeFileSync(join(staging, 'LICENSE.txt'), `${lock.licenseText.join('\n')}\n`);
  writeFileSync(join(staging, '.sha256'), `${lock.sha256}\n`);
} catch (err) {
  rmSync(staging, { recursive: true, force: true });
  throw err;
}
rmSync(target, { recursive: true, force: true });
renameSync(staging, target);
console.log(`ok renpy ${lock.version}: ${wanted.join(', ')} -> vendor/renpy-web`);
