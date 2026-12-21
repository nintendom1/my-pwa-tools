/* global fetch */
// Downloads renpy-8.6.2-web.zip and its checksums.txt from renpy.org, checks
// size and SHA-256 against the pinned values AND against checksums.txt, and
// checks that docs/renpy-spike.md quotes the same values.
// Usage: node scripts/renpy/fetch-web-zip.mjs [outDir]   (default: $RENPY_BUILD_DIR or the OS temp dir)
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const VERSION = '8.6.2';
const BASE = `https://www.renpy.org/dl/${VERSION}`;
const ZIP = `renpy-${VERSION}-web.zip`;
const EXPECTED_SHA256 = 'b626dcc2aea42a0056c515bab73ea02a8aa020682310a3508baa23fe6e5da322';
const EXPECTED_SIZE = 13335355;

const here = dirname(fileURLToPath(import.meta.url));
const out =
  process.argv[2] ?? join(process.env.RENPY_BUILD_DIR ?? join(tmpdir(), 'renpy-spike'), 'download');
mkdirSync(out, { recursive: true });

const fail = (msg) => {
  console.error(`FAIL: ${msg}`);
  process.exit(1);
};
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
const get = async (name) => {
  const res = await fetch(`${BASE}/${name}`);
  if (!res.ok) fail(`${BASE}/${name} -> ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
};

const zipPath = join(out, ZIP);
let zip = existsSync(zipPath) ? readFileSync(zipPath) : null;
if (!zip || sha256(zip) !== EXPECTED_SHA256) {
  zip = await get(ZIP);
  writeFileSync(zipPath, zip);
}
const sums = (await get('checksums.txt')).toString('utf8');
writeFileSync(join(out, 'checksums.txt'), sums);

const actual = sha256(zip);
if (zip.length !== EXPECTED_SIZE) fail(`size ${zip.length} != pinned ${EXPECTED_SIZE}`);
if (actual !== EXPECTED_SHA256) fail(`sha256 ${actual} != pinned ${EXPECTED_SHA256}`);
const sha256Section = sums.split('# sha256')[1] ?? '';
if (!new RegExp(`^${actual}\\s+${ZIP}$`, 'm').test(sha256Section))
  fail('not listed in renpy.org checksums.txt (sha256)');

const doc = readFileSync(join(here, '..', '..', 'docs', 'renpy-spike.md'), 'utf8');
if (!doc.includes(EXPECTED_SHA256)) fail('docs/renpy-spike.md does not quote the pinned SHA-256');
if (!doc.includes(String(EXPECTED_SIZE)))
  fail('docs/renpy-spike.md does not quote the pinned size');

console.log(
  `ok ${ZIP} ${zip.length} bytes sha256 ${actual} (matches renpy.org checksums.txt and the doc)`,
);
console.log(zipPath);
