// A synthetic, clearly labelled demo drive: nothing here is read from your computer. It is shaped
// after real cases (editor cache, Rust build output, a monorepo, a junction loop, zip + extracted
// folder pairs, same-size files that are NOT duplicates) so every part of the UI has something
// to show without granting folder access.
import { type FileSpec, memoryDir, type MemDir, type Spec } from '../fs/memorySource';

const GB = 1024 ** 3;
const MB = 1024 ** 2;
const DAY = 86_400_000;

/** Builds a tiny zip central directory that lists the given files (for the zip-vs-folder probe). */
function zipTail(entries: { name: string; size: number }[]): Uint8Array {
  const enc = new TextEncoder();
  const parts: number[] = [];
  let cd = 0;
  for (const e of entries) {
    const name = enc.encode(e.name);
    const b = new Uint8Array(46 + name.length);
    const dv = new DataView(b.buffer);
    dv.setUint32(0, 0x02014b50, true);
    dv.setUint32(24, e.size, true);
    dv.setUint16(28, name.length, true);
    b.set(name, 46);
    parts.push(...b);
    cd += b.length;
  }
  const eocd = new Uint8Array(22);
  const dv = new DataView(eocd.buffer);
  dv.setUint32(0, 0x06054b50, true);
  dv.setUint16(10, entries.length, true);
  dv.setUint32(12, cd, true);
  return Uint8Array.from([...parts, ...eocd]);
}

export function buildDemo(now: number): { fs: MemDir; rootName: string } {
  const ago = (days: number) => now - days * DAY;
  const f = (size: number, daysAgo: number, extra: Partial<FileSpec> = {}): FileSpec => ({
    size,
    mtime: ago(daysAgo),
    ...extra,
  });
  const spec: Spec = {};
  const put = (path: string, s: number | FileSpec) => (spec[path] = s);
  const day = (d: number) => new Date(ago(d)).toISOString().slice(0, 10);

  // --- video editor cache ------------------------------------------------------------------
  put('Videos/CacheClip/project-a/0001.dvcc', f(31 * GB, 220));
  put('Videos/CacheClip/project-a/0002.dvcc', f(11 * GB, 220));
  put('Videos/CacheClip/project-b/0001.dvcc', f(17 * GB, 90));
  put('Videos/CacheClip/project-c/0001.dvcc', f(3.5 * GB, 70));
  put('Videos/CacheClip/audio/clip-01.mp4.pfl', f(1.2 * GB, 200));
  put('Videos/CacheClip/audio/clip-02.mp4.pfl', f(1.1 * GB, 200));
  put('Videos/Resolve Project Backups/backup-1.drp', f(7 * MB, 30));

  // --- downloaded streams and recordings ---------------------------------------------------
  const clips = [
    'Opening night',
    'Karaoke special',
    'Charity stream',
    'Late chat',
    'Art session',
    'Game marathon',
  ];
  clips.forEach((n, i) =>
    put(
      `Videos/Stream Archive/Clips/${n} [v10000000${i}0].mp4`,
      f((3 + i * 1.7) * GB, 300 - i * 20),
    ),
  );
  for (let i = 0; i < 9; i++)
    put(`Videos/${day(30 - i)}_19-${10 + i}-00.mp4`, f((60 + i * 22) * MB, 30 - i));
  for (let i = 0; i < 6; i++)
    put(`Videos/${day(65 + i)}_21-0${i}-00.mp4`, f((35 + i * 9) * MB, 65 + i));

  // --- screenshots --------------------------------------------------------------------------
  for (let i = 0; i < 6; i++)
    put(
      `Pictures/Screenshots/Screenshot ${day(200 + i * 9)} 10${i}000.png`,
      f(0.9 * MB, 200 + i * 9),
    );
  put('Pictures/Screenshots/Screenshot recent.png', f(1 * MB, 3));

  // --- Rust project with a git worktree and a junction loop ---------------------------------
  put('Projects/engine/Cargo.toml', f(1200, 40));
  put('Projects/engine/Cargo.lock', f(60_000, 40));
  put('Projects/engine/crates/core/lib.rs', f(90_000, 40));
  put('Projects/engine/target/debug/engine.exe', f(14.8 * GB, 40));
  put('Projects/engine/target/debug/deps/libcore.rlib', f(1.4 * GB, 40));
  put('Projects/engine/.git/HEAD', f(21, 40));
  put('Projects/engine/.git/objects/pack/pack-1.pack', f(130 * MB, 40));
  put('Projects/engine/.git/logs/HEAD', {
    size: 160,
    mtime: ago(40),
    head: `0000 abcd Dev <dev@example.invalid> ${Math.floor(ago(40) / 1000)} +0000\tcommit: tune renderer\n`,
  });
  put('Projects/engine/work/runs/run-001.bin', f(7 * GB, 40));
  put('Projects/engine/work/wt/feature-a/.git', f(40, 40));
  put('Projects/engine/work/wt/feature-a/Cargo.toml', f(1200, 40));
  put('Projects/engine/work/wt/feature-a/src/main.rs', f(50_000, 40));
  put('Projects/engine/work/wt/feature-a/target/debug/engine.exe', f(5.2 * GB, 40));

  // --- web projects: active, inactive, and a monorepo ---------------------------------------
  put('Projects/web-app/package.json', f(900, 1));
  put('Projects/web-app/package-lock.json', f(300_000, 1));
  put('Projects/web-app/vite.config.ts', f(400, 1));
  put('Projects/web-app/src/main.tsx', f(3000, 1));
  put('Projects/web-app/node_modules/react/index.js', f(240 * MB, 1));
  put('Projects/web-app/dist/app.js', f(4 * MB, 1));
  put('Projects/web-app/playwright-report/index.html', f(2 * MB, 2));
  put('Projects/web-app/.git/logs/HEAD', {
    size: 160,
    mtime: ago(1),
    head: `0000 abcd Dev <dev@example.invalid> ${Math.floor(ago(1) / 1000)} +0000\tcommit: fix layout\n`,
  });

  put('Projects/old-site/package.json', f(700, 760));
  put('Projects/old-site/package-lock.json', f(200_000, 760));
  put('Projects/old-site/next.config.js', f(300, 760));
  put('Projects/old-site/src/page.tsx', f(4000, 760));
  put('Projects/old-site/node_modules/next/index.js', f(338 * MB, 760));
  put('Projects/old-site/.next/cache/a.bin', f(52 * MB, 760));

  put('Projects/monorepo/package.json', f(500, 45));
  put('Projects/monorepo/package-lock.json', f(500_000, 45));
  put('Projects/monorepo/web/package.json', f(500, 45));
  put('Projects/monorepo/web/src/a.ts', f(2000, 45));
  put('Projects/monorepo/web/node_modules/a/i.js', f(493 * MB, 45));
  put('Projects/monorepo/api/package.json', f(500, 45));
  put('Projects/monorepo/api/node_modules/b/i.js', f(115 * MB, 45));

  put('Projects/ml-tools/requirements.lock', f(3000, 150));
  put('Projects/ml-tools/pyproject.toml', f(900, 150));
  put('Projects/ml-tools/run.py', f(4000, 150));
  put('Projects/ml-tools/.venv/pyvenv.cfg', f(120, 150));
  put('Projects/ml-tools/.venv/Lib/site-packages/torch/lib.dll', f(2.2 * GB, 150));
  put('Projects/ml-tools/__pycache__/run.cpython-313.pyc', f(30_000, 150));

  // --- downloads ----------------------------------------------------------------------------
  put('Downloads/Editor Setup-v1.5.85.exe', f(315 * MB, 220));
  put('Downloads/tool-installer.msi', f(48 * MB, 140));
  put('Downloads/old-report.pdf', f(2 * MB, 900));
  put('Downloads/disc-original.iso', f(3.8 * GB, 400));
  put('Downloads/Game Patches/hd-patch-1a.bin', f(476 * MB, 800));
  put('Downloads/Game Patches/hd-patch-1b.bin', f(476 * MB, 800));
  put('Downloads/Game Patches/hd-patch-1c.bin', f(356 * MB, 800));

  const files = [
    { name: 'app.exe', size: 150 * MB },
    { name: 'data.pak', size: 80 * MB },
  ];
  put('Downloads/app-1.0-web.zip', {
    size: 200 * MB,
    mtime: ago(300),
    tail: zipTail(files.map((x) => ({ name: `app-1.0-web/${x.name}`, size: x.size }))),
  });
  for (const x of files) put(`Downloads/app-1.0-web/${x.name}`, f(x.size, 300));
  put('Downloads/app-0.9-web.zip', {
    size: 190 * MB,
    mtime: ago(330),
    tail: zipTail([{ name: 'app-0.9-web/app.exe', size: 140 * MB }]),
  });
  put('Downloads/app-0.9-web/app.exe', f(120 * MB, 330)); // differs from what the archive lists

  // --- models -------------------------------------------------------------------------------
  put('Models/llama-3-8b-Q4_K_M.gguf', {
    size: 4.9 * GB,
    mtime: ago(100),
    head: 'GGUF\u0003\u0000\u0000\u0000',
  });
  put('Models/llama-3-8b-Q8_0.gguf', {
    size: 8.5 * GB,
    mtime: ago(100),
    head: 'GGUF\u0003\u0000\u0000\u0000',
  });
  put('Models/my-finetune/epoch-9.ckpt', f(6 * GB, 20));
  put('.ollama/models/manifests/registry/library/llama3/8b', f(900, 60));
  put('.ollama/models/blobs/sha256-0a1b2c', f(4.7 * GB, 60));

  // --- app caches ---------------------------------------------------------------------------
  put('AppData/Local/NVIDIA/DXCache/a.bin', f(1.4 * GB, 5));
  put('AppData/Local/pip/Cache/http/a', f(900 * MB, 30));
  put('AppData/Local/npm-cache/_cacache/index-v5/aa', f(2 * MB, 10));
  put('AppData/Local/npm-cache/_cacache/content-v2/sha512/bb', f(1.1 * GB, 10));
  put('AppData/Local/Google/Chrome/User Data/Default/Cache/Cache_Data/data_0', f(780 * MB, 2));
  put('AppData/Local/Google/Chrome/User Data/Default/Login Data', f(48 * 1024, 2));
  put('AppData/Local/Temp/installer-leftover.tmp', f(640 * MB, 40));

  // --- documents, exports, personal ---------------------------------------------------------
  put('Documents/Medical/records-2024.pdf', f(30 * MB, 400));
  put('Documents/Takeout/archive_browser.html', f(40_000, 500));
  put('Documents/Takeout/Drive/export-1.zip', f(1.6 * GB, 500));
  put('Documents/Taxes/2025-return.pdf', f(2 * MB, 200));
  put('Documents/.ssh/id_ed25519', f(400, 600));
  put('Documents/Renders/final-cut.mov', f(2.4 * GB, 120));

  // --- duplicates: one real pair, one same-size pair that is NOT identical -------------------
  put('Documents/Photos/trip.jpg', f(24 * MB, 500, { seed: 11 }));
  put('Documents/Backup/trip-copy.jpg', f(24 * MB, 480, { seed: 11 }));
  put('Documents/Photos/panorama-1.jpg', f(40 * MB, 500, { seed: 21 }));
  put('Documents/Photos/panorama-2.jpg', f(40 * MB, 500, { seed: 22 }));

  // --- virtual machine disk -----------------------------------------------------------------
  put('Docker/wsl/data/ext4.vhdx', f(58 * GB, 3));

  return {
    fs: memoryDir(spec, {
      links: { 'Projects/engine/work/wt/feature-a/work': 'Projects/engine/work' },
    }),
    rootName: 'Demo drive',
  };
}
