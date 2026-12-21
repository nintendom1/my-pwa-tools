// Generates the fixture's two images and one sound. Everything is computed
// here, so the fixture contains no third-party assets.
// Usage: node scripts/renpy/make-fixture-assets.mjs
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  'fixtures',
  'renpy',
  'hello-novel',
  'game',
);
mkdirSync(join(root, 'images'), { recursive: true });
mkdirSync(join(root, 'audio'), { recursive: true });

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
};
const png = (w, h, pixel) => {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) raw.set(pixel(x, y), y * (w * 3 + 1) + 1 + x * 3);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
};

// Background: a vertical dusk gradient with a few hard-edged "hills".
writeFileSync(
  join(root, 'images', 'bg_hills.png'),
  png(1280, 720, (x, y) => {
    const hill = 520 + 40 * Math.sin(x / 90) + 25 * Math.sin(x / 33);
    if (y > hill) return [30, 60 + ((y - hill) % 40), 50];
    const t = y / 720;
    return [Math.round(40 + 160 * t), Math.round(50 + 90 * t), Math.round(120 + 40 * t)];
  }),
);
// Sprite: a simple lantern-like shape on a flat colour.
writeFileSync(
  join(root, 'images', 'lantern.png'),
  png(240, 360, (x, y) => {
    const dx = x - 120;
    const dy = y - 190;
    if (dx * dx + dy * dy < 90 * 90) return [255, 200 - Math.round(dy / 3), 80];
    if (Math.abs(dx) < 6 && y < 100) return [60, 60, 70];
    return [20, 20, 28];
  }),
);

// Sound: a 0.4 s two-note chime, 16-bit mono PCM at 22.05 kHz.
const rate = 22050;
const n = Math.round(rate * 0.4);
const pcm = Buffer.alloc(n * 2);
for (let i = 0; i < n; i++) {
  const t = i / rate;
  const f = t < 0.2 ? 660 : 880;
  const env = Math.exp(-6 * (t % 0.2));
  pcm.writeInt16LE(Math.round(Math.sin(2 * Math.PI * f * t) * env * 12000), i * 2);
}
const hdr = Buffer.alloc(44);
hdr.write('RIFF', 0);
hdr.writeUInt32LE(36 + pcm.length, 4);
hdr.write('WAVEfmt ', 8);
hdr.writeUInt32LE(16, 16);
hdr.writeUInt16LE(1, 20);
hdr.writeUInt16LE(1, 22);
hdr.writeUInt32LE(rate, 24);
hdr.writeUInt32LE(rate * 2, 28);
hdr.writeUInt16LE(2, 32);
hdr.writeUInt16LE(16, 34);
hdr.write('data', 36);
hdr.writeUInt32LE(pcm.length, 40);
writeFileSync(join(root, 'audio', 'chime.wav'), Buffer.concat([hdr, pcm]));
console.log('fixture assets written');
