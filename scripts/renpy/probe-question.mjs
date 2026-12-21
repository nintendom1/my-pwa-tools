/* global HEAPU8, document, URL, setTimeout, setInterval, clearInterval */
// Loads RenPy's bundled sample (The Question, built by build-the-question.sh) through a Blob URL
// in Chromium and WebKit and records sizes, start time, wasm heap and rough process memory.
// Usage: node scripts/renpy/probe-question.mjs
import { execFile } from 'node:child_process';
import { readFileSync, statSync, writeFileSync, createReadStream, existsSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { promisify } from 'node:util';
import { chromium, webkit } from 'playwright';

const run = promisify(execFile);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const mb = (n) => Math.round((n / 1048576) * 10) / 10;
const buildDir = process.env.RENPY_BUILD_DIR ?? join(tmpdir(), 'renpy-spike');
const dir = join(buildDir, 'question-inzip');
if (!existsSync(join(dir, 'game.zip')))
  throw new Error('run scripts/renpy/build-the-question.sh first');
const TAG = `--renpy-probe=${process.pid}`;
const MIME = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.wasm': 'application/wasm',
  '.json': 'application/json',
};

const server = http.createServer((req, res) => {
  const file = join(dir, new URL(req.url, 'http://x').pathname);
  if (!file.startsWith(dir) || !existsSync(file) || !statSync(file).isFile())
    return void res.writeHead(404).end();
  res.writeHead(200, {
    'content-type': MIME[extname(file)] ?? 'application/octet-stream',
    'content-length': statSync(file).size,
  });
  createReadStream(file).pipe(res);
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const origin = `http://127.0.0.1:${server.address().port}`;
const host = readFileSync(join(dir, 'index.html'), 'utf8')
  .replace(/<script>[\s\S]*?gameZipURL[\s\S]*?<\/script>/, '')
  .replace(
    /<script src="renpy-pre.js"><\/script>\s*<script async type="text\/javascript" src="renpy.js"><\/script>/,
    `<input id="pick" type="file" style="position:fixed;bottom:0;left:0;z-index:9"><script>
const load = (src) => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = no; document.body.append(s); });
document.getElementById('pick').addEventListener('change', async (e) => { window.gameZipURL = URL.createObjectURL(e.target.files[0]); await load('renpy-pre.js'); await load('renpy.js'); });
</script>`,
  );

const rss = async (name) => {
  const rows = (
    await run('ps', ['-A', '-o', 'pid=,ppid=,rss=,command='], { maxBuffer: 1 << 26 })
  ).stdout
    .trim()
    .split('\n')
    .map((l) => l.trim().match(/^(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/))
    .filter(Boolean)
    .map((m) => ({ pid: +m[1], ppid: +m[2], rss: +m[3], cmd: m[4] }));
  if (name !== 'chromium')
    return (
      rows.filter((r) => /ms-playwright\/webkit/.test(r.cmd)).reduce((s, r) => s + r.rss, 0) * 1024
    );
  const kids = new Set([rows.find((r) => r.cmd.includes(TAG))?.pid]);
  for (let grew = true; grew;) {
    grew = false;
    for (const r of rows)
      if (kids.has(r.ppid) && !kids.has(r.pid)) {
        kids.add(r.pid);
        grew = true;
      }
  }
  return rows.filter((r) => kids.has(r.pid)).reduce((s, r) => s + r.rss, 0) * 1024;
};

const report = {
  game: 'the_question',
  zipBytes: statSync(join(dir, 'game.zip')).size,
  controlZipBytes: statSync(join(buildDir, 'question-control', 'game.zip')).size,
  results: [],
};
for (const [name, type] of [
  ['chromium', chromium],
  ['webkit', webkit],
]) {
  const browser = await type.launch(name === 'chromium' ? { args: [TAG] } : {});
  const base = await rss(name);
  const page = await (
    await browser.newContext({ viewport: { width: 1280, height: 720 } })
  ).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route(`${origin}/host.html`, (route) =>
    route.fulfill({ contentType: 'text/html', body: host }),
  );
  await page.goto(`${origin}/host.html`);
  const t0 = Date.now();
  await page.setInputFiles('#pick', join(dir, 'game.zip'));
  let peak = 0;
  const timer = setInterval(async () => (peak = Math.max(peak, await rss(name))), 500);
  await page.waitForFunction(() => !document.getElementById('presplash'), null, {
    timeout: 180000,
  });
  const startMs = Date.now() - t0;
  for (let i = 0; i < 4; i++) {
    await page.mouse.click(640, 360);
    await sleep(1200);
  }
  clearInterval(timer);
  await page.screenshot({ path: join(buildDir, `shot-question-${name}.png`) });
  report.results.push({
    browser: name,
    version: browser.version(),
    startMs,
    wasmHeapMB: mb(await page.evaluate(() => HEAPU8.length)),
    baselineRssMB: mb(base),
    peakRssMB: mb(peak),
    pageErrors: errors.slice(0, 3),
  });
  await browser.close();
}
server.close();
writeFileSync(join(buildDir, 'probe-question-report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 1));
