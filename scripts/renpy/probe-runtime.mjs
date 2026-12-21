/* global HEAPU8, window, document, navigator, indexedDB, caches, URL, FS, fetch, setTimeout, setInterval, clearInterval, performance, location */
// Playwright probe for the Ren'Py 8.6.2 web runtime (Chromium and WebKit). Not part of Vitest.
// Prerequisites: scripts/renpy/build-fixture.sh has run; for the service-worker check, `npm run build` has run.
// Usage: node scripts/renpy/probe-runtime.mjs [--browsers=chromium,webkit] [--out=<file.json>]
// Output: a JSON report (the numbers quoted in docs/renpy-spike.md) and a one-line summary per check.
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFileSync, writeFileSync, existsSync, statSync, createReadStream } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, dirname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, webkit } from 'playwright';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..');
const buildDir = process.env.RENPY_BUILD_DIR ?? join(tmpdir(), 'renpy-spike');
const arg = (name, dflt) =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? dflt;
const browsers = arg('browsers', 'chromium,webkit').split(',');
const outFile = arg('out', join(buildDir, 'probe-report.json'));
const SAVE_DIR = '/home/web_user/.renpy/hello-novel-fixture';
const MIME = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.wasm': 'application/wasm',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.wav': 'audio/wav',
  '.data': 'application/octet-stream',
  '.zip': 'application/zip',
};
const TAG = `--renpy-probe=${process.pid}`; // marks our Chromium so its process tree can be found
const execFileAsync = promisify(execFile);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const mb = (n) => Math.round((n / 1048576) * 10) / 10;

for (const d of ['control', 'inzip']) {
  if (!existsSync(join(buildDir, d, 'game.zip')))
    throw new Error(`missing ${buildDir}/${d}; run scripts/renpy/build-fixture.sh first`);
}

// ---- static server: /ctl/ -> control export, /inzip/ -> every-asset-in-zip export, /my-pwa-tools/ -> dist (the app's real base path) (optional) ----
function serve(roots) {
  const log = [];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    const prefix = Object.keys(roots).find((p) => url.pathname.startsWith(p));
    if (!prefix) return void res.writeHead(404).end();
    let rel = decodeURIComponent(url.pathname.slice(prefix.length)) || '/';
    if (rel.endsWith('/')) rel += 'index.html';
    const file = normalize(join(roots[prefix], rel));
    if (!file.startsWith(roots[prefix]) || !existsSync(file) || !statSync(file).isFile()) {
      log.push({ path: url.pathname, status: 404 });
      return void res.writeHead(404).end();
    }
    const size = statSync(file).size;
    log.push({ path: url.pathname, status: 200, size });
    // No COOP/COEP/CORP headers on purpose: this is what GitHub Pages sends.
    res.writeHead(200, {
      'content-type': MIME[extname(file)] ?? 'application/octet-stream',
      'content-length': size,
    });
    createReadStream(file).pipe(res);
  });
  return new Promise((ok) =>
    server.listen(0, '127.0.0.1', () =>
      ok({ server, log, origin: `http://127.0.0.1:${server.address().port}` }),
    ),
  );
}

// ---- host page: stock index.html with the game fed from a file picker through a Blob URL ----
function hostHtml(indexHtml) {
  return indexHtml.replace(/<script>[\s\S]*?gameZipURL[\s\S]*?<\/script>/, '').replace(
    /<script src="renpy-pre.js"><\/script>\s*<script async type="text\/javascript" src="renpy.js"><\/script>/,
    `<input id="pick" type="file" style="position:fixed;bottom:0;left:0;z-index:9">
<script>
const load = (src) => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = no; document.body.append(s); });
document.getElementById('pick').addEventListener('change', async (e) => {
  window.gameZipURL = URL.createObjectURL(e.target.files[0]); // the mechanism under test
  window.__blobUrl = window.gameZipURL;
  await load('renpy-pre.js');
  await load('renpy.js');
});
</script>`,
  );
}

// Runs before the page scripts. Logs every FS.syncfs call; optionally gives the game its own IndexedDB database.
const initScript = (gameId) => `
window.__sync = [];
window.Module = { preRun: [function () {
  const orig = FS.syncfs.bind(FS);
  FS.syncfs = function (populate, cb) {
    const entry = { populate: typeof populate === 'boolean' ? populate : true, t: performance.now() };
    window.__sync.push(entry);
    const done = (err) => { entry.doneAt = performance.now(); entry.err = err ? String(err) : null; if (cb) cb(err); };
    return typeof populate === 'function' ? orig(done) : orig(populate, done);
  };
  ${gameId ? `const getDB = IDBFS.getDB.bind(IDBFS); IDBFS.getDB = (name, cb) => getDB(${JSON.stringify(`game-${gameId}:`)} + name, cb);` : ''}
}] };`;

async function rssOfBrowser(browser, name) {
  // Chromium: sum of the browser process tree. WebKit: processes started from the Playwright WebKit folder.
  const rows = (
    await execFileAsync('ps', ['-A', '-o', 'pid=,ppid=,rss=,command='], { maxBuffer: 1 << 26 })
  ).stdout
    .trim()
    .split('\n')
    .map((l) => {
      const m = l.trim().match(/^(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/);
      return m ? { pid: +m[1], ppid: +m[2], rss: +m[3], cmd: m[4] } : null;
    })
    .filter(Boolean);
  if (name === 'chromium') {
    const root = rows.find((r) => r.cmd.includes(TAG))?.pid;
    const kids = new Set([root]);
    for (let grew = true; grew;) {
      grew = false;
      for (const r of rows)
        if (kids.has(r.ppid) && !kids.has(r.pid)) {
          kids.add(r.pid);
          grew = true;
        }
    }
    return rows.filter((r) => kids.has(r.pid)).reduce((s, r) => s + r.rss, 0) * 1024;
  }
  return (
    rows.filter((r) => /ms-playwright\/webkit/.test(r.cmd)).reduce((s, r) => s + r.rss, 0) * 1024
  );
}

async function startedMs(page, t0) {
  await page.waitForFunction(() => !document.getElementById('presplash'), null, {
    timeout: 120000,
  });
  return Math.round(performance.now() - t0);
}
const wasmBytes = (page) =>
  page.evaluate(() => (typeof HEAPU8 !== 'undefined' ? HEAPU8.length : null)).catch(() => null);

// Canvas is 960x720 centred in the 1280x720 viewport (game 800x600, scale 1.2).
const UI = {
  quickSave: [890, 17],
  save: [1010, 17],
  load: [1088, 17],
  slot1: [210, 60],
  ret: [205, 194],
  carry: [215, 563],
  leave: [219, 595],
  dialogue: { x: 160, y: 540, width: 960, height: 180 },
};
async function click(page, [x, y], wait = 900) {
  await page.mouse.click(x, y);
  await sleep(wait);
}
const dialogueShot = async (page) => {
  await page.mouse.move(640, 300); // keep hover states out of the comparison
  await sleep(600);
  const png = await page.screenshot({ clip: UI.dialogue });
  return createHash('sha1').update(png).digest('hex');
};
async function playToChoice(page, pick) {
  await click(page, [640, 360]);
  await click(page, [640, 360]);
  await click(page, UI[pick]);
  return dialogueShot(page); // the line shown after the choice
}

async function run(browserName, ctxs) {
  let refLine; // dialogue pixels after choosing 'Carry it' in the self-contained export
  const type = browserName === 'webkit' ? webkit : chromium;
  const launch = () => type.launch(browserName === 'chromium' ? { args: [TAG] } : {});
  let browser = await launch();
  const r = { browser: browserName, version: browser.version() };
  const logs = [];
  const open = async (opts = {}) => {
    const ctx = opts.ctx ?? (await browser.newContext({ viewport: { width: 1280, height: 720 } }));
    const page = await ctx.newPage();
    page.on('pageerror', (e) => logs.push(`pageerror: ${e.message}`));
    page.on('console', (m) => {
      if (/error|abort|fail/i.test(m.text()) && !/GL Driver/.test(m.text()))
        logs.push(`console: ${m.text().slice(0, 160)}`);
    });
    return { ctx, page };
  };
  const picker = async (
    page,
    origin,
    gameId,
    variant = 'inzip',
    zip = join(buildDir, 'inzip', 'game.zip'),
  ) => {
    await page.addInitScript(initScript(gameId));
    await page.route(`${origin}/${variant}/host.html`, async (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: hostHtml(
          readFileSync(
            join(buildDir, variant === 'ctl' ? 'control' : 'inzip', 'index.html'),
            'utf8',
          ),
        ),
      }),
    );
    await page.goto(`${origin}/${variant}/host.html`);
    await page.setInputFiles('#pick', zip);
  };

  const step = (m) => console.log(`  [${browserName}] ${m}`);
  // 1. Control: the stock exported page, served without cross-origin isolation headers.
  {
    const { origin, log, server } = await ctxs();
    const base = await rssOfBrowser(browser, browserName); // browser with no page open yet
    const { page } = await open();
    const t0 = Date.now();
    await page.addInitScript(initScript(null));
    await page.goto(`${origin}/ctl/index.html`);
    let peakRss = 0,
      peakWasm = 0,
      peakJs = 0;
    step('control: loading');
    const sampler = setInterval(async () => {
      peakRss = Math.max(peakRss, await rssOfBrowser(browser, browserName));
      peakWasm = Math.max(peakWasm, (await wasmBytes(page)) ?? 0);
      peakJs = Math.max(
        peakJs,
        await page.evaluate(() => performance.memory?.usedJSHeapSize ?? 0).catch(() => 0),
      );
    }, 400);
    await page.waitForFunction(() => !document.getElementById('presplash'), null, {
      timeout: 120000,
    });
    const startMs = Date.now() - t0;
    await sleep(1500);
    clearInterval(sampler);
    r.control = {
      startMs,
      crossOriginIsolated: await page.evaluate(() => window.crossOriginIsolated),
      sharedArrayBuffer: await page.evaluate(() => typeof SharedArrayBuffer),
      requests: log.filter((x) => x.status === 200).map((x) => `${x.path} ${x.size}`),
      notFound: log.filter((x) => x.status === 404).map((x) => x.path),
      baselineRssMB: mb(base),
      peakRssMB: mb(peakRss),
      peakWasmHeapMB: mb(peakWasm),
      peakJsHeapMB: mb(peakJs),
      syncCallsAtStart: await page.evaluate(() => window.__sync.map((s) => s.populate)),
      saveDirAfterStart: await page.evaluate((d) => {
        try {
          return FS.readdir(d);
        } catch (e) {
          return String(e);
        }
      }, SAVE_DIR),
    };
    log.length = 0;
    server.close();
    await browser.close();
    browser = await launch(); // fresh process tree for the next measurement
  }

  // 2. Blob URL from a file picker feeds the runtime (inzip export), plus saves, sync timing and per-game isolation.
  {
    const { origin, log, server } = await ctxs();
    const base = await rssOfBrowser(browser, browserName);
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const a = await open({ ctx });
    const t0 = Date.now();
    await picker(a.page, origin, null);
    let peakRss = 0,
      peakWasm = 0;
    const sampler = setInterval(async () => {
      peakRss = Math.max(peakRss, await rssOfBrowser(browser, browserName));
      peakWasm = Math.max(peakWasm, (await wasmBytes(a.page)) ?? 0);
    }, 400);
    await a.page.waitForFunction(() => !document.getElementById('presplash'), null, {
      timeout: 120000,
    });
    const startMs = Date.now() - t0;
    clearInterval(sampler);
    step('blob: started');
    refLine = await playToChoice(a.page, 'carry');
    const t = await a.page.evaluate(() => performance.now());
    await click(a.page, UI.quickSave, 100); // quick save: writes quick-1-LT1.save, then the runtime calls FS.syncfs(false)
    await a.page
      .waitForFunction((n) => window.__sync.filter((s) => !s.populate && s.doneAt).length > n, 0, {
        timeout: 15000,
      })
      .catch(() => null);
    await sleep(500);
    const sync = await a.page.evaluate(() => window.__sync);
    r.blob = {
      blobUrlPrefix: (await a.page.evaluate(() => window.__blobUrl)).replace(
        /[0-9a-f-]{36}$/,
        '<uuid>',
      ),
      gameZipRequestedFromServer: log.some((x) => x.path.endsWith('/game.zip')),
      requests: log
        .filter((x) => !/(index|host)\.html$/.test(x.path))
        .map((x) => `${x.path} ${x.status} ${x.size ?? ''}`),
      startMs,
      baselineRssMB: mb(base),
      peakRssMB: mb(peakRss),
      peakWasmHeapMB: mb(peakWasm),
      syncTimeline: sync.map((s) => ({
        kind: s.populate ? 'load(IDB->FS)' : 'save(FS->IDB)',
        atMsAfterChoice: Math.round(s.t - t),
        tookMs: s.doneAt ? Math.round(s.doneAt - s.t) : null,
        err: s.err,
      })),
      saveFilesAfterQuickSave: await a.page.evaluate((d) => {
        const o = {};
        for (const f of FS.readdir(d)) if (f[0] !== '.') o[f] = FS.stat(`${d}/${f}`).size;
        return o;
      }, SAVE_DIR),
      idbDatabases: (await a.page.evaluate(() => indexedDB.databases())).map((d) => d.name),
      pageErrors: logs.splice(0),
    };
    await a.page.screenshot({ path: join(buildDir, `shot-blob-${browserName}.png`) });

    // Loss window: a file written to the save directory without FS.syncfs is gone after a reload; with it, it survives.
    await a.page.evaluate((d) => {
      FS.writeFile(`${d}/probe-unsynced.txt`, 'a');
      FS.writeFile(`${d}/probe-synced.txt`, 'b');
    }, SAVE_DIR);
    await a.page.evaluate(() => new Promise((ok) => FS.syncfs(false, ok))); // persists both
    await a.page.evaluate((d) => {
      FS.writeFile(`${d}/probe-unsynced.txt`, 'changed-after-last-sync');
      FS.writeFile(`${d}/probe-new-unsynced.txt`, 'c');
    }, SAVE_DIR);
    await a.page.close();
    const b = await open({ ctx });
    await picker(b.page, origin, null);
    await startedMs(b.page, Date.now());
    r.lossWindow = await b.page.evaluate((d) => {
      const read = (f) => {
        try {
          return FS.readFile(`${d}/${f}`, { encoding: 'utf8' });
        } catch {
          return null;
        }
      };
      return {
        syncedFile: read('probe-synced.txt'),
        editedAfterSync: read('probe-unsynced.txt'),
        createdAfterSync: read('probe-new-unsynced.txt'),
        quicksaveStillThere: FS.readdir(d).includes('quick-1-LT1.save'),
      };
    }, SAVE_DIR);

    // Per-game save area: patch IDBFS.getDB before the runtime mounts, so each game id gets its own database.
    await b.page.close();
    const results = {};
    let savedDialogue = null;
    for (const id of ['A', 'B', 'A']) {
      const p = await open({ ctx });
      await picker(p.page, origin, id);
      await startedMs(p.page, Date.now());
      const key = `${id}#${Object.keys(results).filter((k) => k.startsWith(id)).length + 1}`;
      if (key === 'A#1') {
        savedDialogue = await playToChoice(p.page, 'leave'); // hash of the line shown at save time
        await click(p.page, UI.save);
        await click(p.page, UI.slot1);
        await click(p.page, UI.ret);
        await sleep(1200);
      }
      if (key === 'A#2') {
        await click(p.page, UI.load);
        await click(p.page, UI.slot1, 1500);
        r.loadRestoredSavedLine = (await dialogueShot(p.page)) === savedDialogue;
        await p.page.screenshot({ path: join(buildDir, `shot-after-load-${browserName}.png`) });
      }
      results[key] = await p.page.evaluate(
        (d) => ({
          files: FS.readdir(d).filter((f) => f[0] !== '.' && !f.startsWith('probe')),
          dbs: null,
        }),
        SAVE_DIR,
      );
      results[key].dbs = (await p.page.evaluate(() => indexedDB.databases()))
        .map((d) => d.name)
        .sort();
      await p.page.close();
    }
    r.perGameSaves = results;
    // Deleting a game's saves is one deleteDatabase call.
    const del = await open({ ctx });
    await del.page.goto(`${origin}/inzip/host.html`);
    r.deleteGameSaves = await del.page.evaluate(async () => {
      await new Promise((ok) => {
        const q = indexedDB.deleteDatabase('game-A:/home/web_user/.renpy');
        q.onsuccess = q.onerror = q.onblocked = ok;
      });
      return (await indexedDB.databases()).map((d) => d.name).sort();
    });
    await ctx.close();
    server.close();
  }

  // 3. Control build's game.zip lacks the progressive assets: feeding only game.zip leaves images missing.
  {
    const { origin, log, server } = await ctxs();
    const { page } = await open();
    await picker(page, origin, null, 'ctl', join(buildDir, 'control', 'game.zip'));
    let blocked = 0;
    await page.route(`${origin}/ctl/game/**`, (route) => {
      blocked++;
      return route.abort();
    });
    await startedMs(page, Date.now());
    await playToChoice(page, 'carry');
    await sleep(1500);
    await page.screenshot({ path: join(buildDir, `shot-blob-nosprites-${browserName}.png`) });
    r.blobWithoutProgressiveFiles = {
      progressiveRequestsBlocked: blocked,
      serverSawGameDirRequests: log.filter((x) => x.path.includes('/game/')).length,
    };
    server.close();
  }

  // 3a. Same control export, game.zip from a Blob, but the host page redirects the runtime's relative
  // XMLHttpRequest("game/<file>") progressive downloads to Blob URLs (stand-in for files kept in OPFS/IndexedDB).
  {
    const { origin, server } = await ctxs();
    const { page } = await open();
    await page.addInitScript(`
      window.__rewritten = [];
      const open = XMLHttpRequest.prototype.open;
      XMLHttpRequest.prototype.open = function (method, url, ...rest) {
        if (typeof url === 'string' && url.startsWith('game/') && window.__remote?.[url]) { window.__rewritten.push(url); url = window.__remote[url]; }
        return open.call(this, method, url, ...rest);
      };`);
    await picker(page, origin, null, 'ctl', join(buildDir, 'control', 'game.zip'));
    // Blob URLs for the three progressive files, created before the runtime asks for them (picker already started it, so redo cleanly):
    await page.evaluate(async (o) => {
      window.__remote = {};
      for (const f of ['audio/chime.wav', 'images/bg_hills.png', 'images/lantern.png']) {
        window.__remote['game/' + f] = URL.createObjectURL(
          await (await fetch(`${o}/ctl/game/${f}`)).blob(),
        );
      }
    }, origin);
    await startedMs(page, Date.now());
    const line = await playToChoice(page, 'carry');
    r.blobWithRedirectedProgressiveFiles = {
      rewrittenXhrs: await page.evaluate(() => window.__rewritten.length),
      looksLikeSelfContainedRun: line === refLine,
    };
    await page.screenshot({ path: join(buildDir, `shot-blob-redirected-${browserName}.png`) });
    server.close();
  }

  // 3b. A game.zip without the renpy/ engine package (what a bare game folder zipped by hand looks like).
  {
    const { origin, server } = await ctxs();
    const bare = join(buildDir, 'inzip-no-engine.zip');
    writeFileSync(bare, readFileSync(join(buildDir, 'inzip', 'game.zip')));
    await execFileAsync('zip', ['-q', '-d', bare, 'renpy/*', 'main.py']);
    const { page } = await open();
    await picker(page, origin, null, 'inzip', bare);
    const started = await page
      .waitForFunction(() => !document.getElementById('presplash'), null, { timeout: 30000 })
      .then(
        () => true,
        () => false,
      );
    await sleep(1500);
    r.gameZipWithoutEngine = {
      zipBytes: statSync(bare).size,
      reachedGame: started,
      status: (
        await page.evaluate(() => document.getElementById('statusTextDiv')?.innerText ?? '')
      ).slice(0, 200),
      errors: logs.splice(0).slice(0, 3),
    };
    await page.screenshot({ path: join(buildDir, `shot-no-engine-${browserName}.png`) });
    server.close();
  }
  step('3 done');
  // 4. loadCache / clearCache messages against the app's real Workbox service worker.
  if (existsSync(join(repo, 'dist', 'sw.js'))) {
    const { origin, server } = await serve({ '/my-pwa-tools/': join(repo, 'dist') });
    const { page } = await open();
    await page.goto(`${origin}/my-pwa-tools/`);
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => 0));
    step('sw registered');
    await page.reload();
    await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 15000 });
    const before = await page.evaluate(async () => {
      const o = {};
      for (const k of await caches.keys()) o[k] = (await (await caches.open(k)).keys()).length;
      return o;
    });
    const swErrors = [];
    page.on('pageerror', (e) => swErrors.push(e.message));
    const out = await page.evaluate(async () => {
      const c = navigator.serviceWorker.controller;
      const res = [];
      try {
        c.postMessage(['loadCache']);
        res.push('loadCache posted');
        c.postMessage(['clearCache']);
        res.push('clearCache posted');
      } catch (e) {
        res.push(`threw ${e}`);
      }
      await new Promise((ok) => setTimeout(ok, 1000));
      const r1 = await fetch(location.pathname + 'index.html');
      return { res, fetchStatus: r1.status, stillControlled: !!navigator.serviceWorker.controller };
    });
    const after = await page.evaluate(async () => {
      const o = {};
      for (const k of await caches.keys()) o[k] = (await (await caches.open(k)).keys()).length;
      return o;
    });
    r.serviceWorker = {
      ...out,
      cachesBefore: before,
      cachesAfter: after,
      unchanged: JSON.stringify(before) === JSON.stringify(after),
      pageErrors: swErrors,
    };
    server.close();
  } else {
    r.serviceWorker = 'skipped: run `npm run build` first';
  }

  await browser.close();
  return r;
}

const report = { renpy: '8.6.2', date: new Date().toISOString().slice(0, 10), results: [] };
for (const b of browsers) {
  console.log(`== ${b}`);
  const r = await run(b, () =>
    serve({ '/ctl/': join(buildDir, 'control'), '/inzip/': join(buildDir, 'inzip') }),
  );
  console.log(JSON.stringify(r, null, 1));
  report.results.push(r);
}
writeFileSync(outFile, JSON.stringify(report, null, 2));
console.log(`report: ${outFile}`);
