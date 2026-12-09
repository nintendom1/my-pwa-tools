// Generates simple placeholder PWA icons (no image dependencies). Run: node scripts/make-icons.mjs
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

function crc32(buf) {
  let c,
    crc = ~0;
  for (const b of buf) {
    c = (crc ^ b) & 255;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return ~crc >>> 0;
}
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};

/** Blue square with a white 2x2 "collage" glyph; `inset` shrinks the glyph for maskable safe zone. */
function png(size, inset) {
  const raw = Buffer.alloc(size * (size * 3 + 1));
  const g0 = Math.round(size * inset);
  const gap = Math.round(size * 0.04);
  const cell = Math.floor((size - 2 * g0 - gap) / 2);
  const inCell = (v) =>
    (v >= g0 && v < g0 + cell) || (v >= g0 + cell + gap && v < g0 + 2 * cell + gap);
  for (let y = 0; y < size; y++) {
    const row = y * (size * 3 + 1);
    raw[row] = 0;
    for (let x = 0; x < size; x++) {
      const white = inCell(x) && inCell(y);
      const o = row + 1 + x * 3;
      raw[o] = white ? 255 : 37;
      raw[o + 1] = white ? 255 : 99;
      raw[o + 2] = white ? 255 : 235;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

mkdirSync('public/icons', { recursive: true });
writeFileSync('public/icons/icon-192.png', png(192, 0.2));
writeFileSync('public/icons/icon-512.png', png(512, 0.2));
writeFileSync('public/icons/maskable-512.png', png(512, 0.3));
writeFileSync('public/icons/apple-touch-icon.png', png(180, 0.2));
console.log('icons written');
