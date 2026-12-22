// End-to-end check of the Ren'Py player tool (issue #19), Chromium and WebKit. Playwright, not Vitest.
// Usage:  npm run renpy:fetch && npm run build && npx tsx scripts/renpy/inspect-renpy.ts [chromium|webkit]
// Test games come from the SDK builds (scripts/renpy/build-fixture.sh, build-the-question.sh) in
// RENPY_BUILD_DIR (default <tmp>/renpy-spike). Web export zips are made from the export folders with
// `zip` when missing. Without the runtime in vendor/ or without the builds the script says so and exits 0.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateRawSync, crc32 } from 'node:zlib';
import { preview } from 'vite';
import { chromium, webkit, type BrowserContext, type Page } from 'playwright';

const BUILD = (process.env.RENPY_BUILD_DIR ?? join(tmpdir(), 'renpy-spike')).replace(/\/$/, '');
const PORT = 4180;
const ORIGIN = `http://localhost:${PORT}`;
const APP = `${ORIGIN}/my-pwa-tools/`;
const TOOL = `${APP}#/tools/renpy-player`;
const SHOTS = join(BUILD, 'inspect-shots');
const wanted = process.argv[2];

const need = [
  'vendor/renpy-web/renpy.wasm',
  'dist/index.html',
  `${BUILD}/inzip/game.zip`,
  `${BUILD}/control`,
  `${BUILD}/question-inzip/game.zip`,
  `${BUILD}/question-control`,
];
const missing = need.filter((p) => !existsSync(p));
if (missing.length) {
  console.log(
    `SKIPPED: missing ${missing.join(', ')}.\n` +
      'Run: npm run renpy:fetch; npm run build; RENPY_SDK=... scripts/renpy/build-fixture.sh; ' +
      'scripts/renpy/build-the-question.sh (RENPY_BUILD_DIR selects the output folder).',
  );
  process.exit(0);
}
mkdirSync(SHOTS, { recursive: true });

function webExportZip(dir: string): string {
  const out = `${dir}.zip`;
  if (!existsSync(out)) {
    const r = spawnSync('zip', ['-qrX', out, '.'], { cwd: dir });
    if (r.status !== 0) throw new Error(`zip failed for ${dir}`);
  }
  return out;
}

/** Minimal ZIP writer (deflate) for the junk archives used in the error cases. */
function makeZip(files: Record<string, Buffer | string>): Buffer {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, data] of Object.entries(files)) {
    const raw = Buffer.from(data);
    const comp = deflateRawSync(raw);
    const nm = Buffer.from(name);
    const crc = crc32(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(comp.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nm.length, 26);
    parts.push(local, nm, comp);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(20, 4);
    c.writeUInt16LE(20, 6);
    c.writeUInt16LE(8, 10);
    c.writeUInt32LE(crc, 16);
    c.writeUInt32LE(comp.length, 20);
    c.writeUInt32LE(raw.length, 24);
    c.writeUInt16LE(nm.length, 28);
    c.writeUInt32LE(offset, 42);
    central.push(c, nm);
    offset += 30 + nm.length + comp.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cd, end]);
}

const files = {
  'fixture-inzip': `${BUILD}/inzip/game.zip`,
  'fixture-web': webExportZip(`${BUILD}/control`),
  'question-inzip': `${BUILD}/question-inzip/game.zip`,
  'question-web': webExportZip(`${BUILD}/question-control`),
};
/** The fixture game.zip with its script_version.txt rewritten to Ren'Py 8.5.0 (built once). */
function otherVersionZip(): string {
  const dir = join(BUILD, 'other-version');
  const out = join(dir, 'game.zip');
  if (existsSync(out)) return out;
  mkdirSync(join(dir, 'game'), { recursive: true });
  copyFileSync(files['fixture-inzip'], out);
  writeFileSync(join(dir, 'game', 'script_version.txt'), '(8, 5, 0)');
  const r = spawnSync('zip', ['-q', 'game.zip', 'game/script_version.txt'], { cwd: dir });
  if (r.status !== 0) throw new Error('zip failed for the other-version fixture');
  return out;
}
const junk = {
  broken: (() => {
    const b = readFileSync(files['fixture-inzip']);
    return b.subarray(0, Math.floor(b.length / 2));
  })(),
  photo: Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.alloc(4096, 7),
  ]),
  desktop: makeZip({
    'MyGame-1.0-pc/MyGame.exe': 'MZ',
    'MyGame-1.0-pc/MyGame.sh': '#!/bin/sh\n',
    'MyGame-1.0-pc/game/script.rpy': 'label start:\n    "Hi"\n',
    'MyGame-1.0-pc/renpy/__init__.py': '',
    'MyGame-1.0-pc/lib/py3-windows-x86_64/python.exe': 'MZ',
  }),
};

interface Row {
  browser: string;
  name: string;
  ok: boolean;
  detail: string;
}
const rows: Row[] = [];
const timings: Record<string, number | string> = {};
const offOrigin: string[] = [];
let requestCount = 0;

function record(browser: string, name: string, ok: boolean, detail = ''): void {
  rows.push({ browser, name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} [${browser}] ${name}${detail ? ` - ${detail}` : ''}`);
}
async function check(
  browser: string,
  name: string,
  fn: () => Promise<string | void>,
): Promise<void> {
  try {
    record(browser, name, true, (await fn()) ?? '');
  } catch (e) {
    record(
      browser,
      name,
      false,
      String((e as Error).message ?? e)
        .split('\n')[0]
        ?.slice(0, 220) ?? '',
    );
  }
}

const started = (page: Page) =>
  page.waitForFunction(
    () => {
      const f = document.querySelector('iframe.rp-frame') as HTMLIFrameElement | null;
      const d = f?.contentDocument;
      return !!d && !d.getElementById('presplash') && !!d.getElementById('canvas');
    },
    null,
    { timeout: 120000 },
  );
const frameBox = async (page: Page) => {
  const b = await page.locator('iframe.rp-frame').boundingBox();
  if (!b) throw new Error('no game frame');
  return b;
};
const click = async (page: Page, x: number, y: number, wait = 700) => {
  const b = await frameBox(page);
  await page.mouse.click(b.x + x * b.width, b.y + y * b.height);
  await page.waitForTimeout(wait);
};
const shot = (page: Page) => page.locator('iframe.rp-frame').screenshot();
/** Mean absolute channel difference (0 to 255) between two PNGs, decoded in a scratch page. */
async function imageDiff(ctx: BrowserContext, a: Buffer, c: Buffer): Promise<number> {
  const p = await ctx.newPage();
  try {
    // A string script: tsx would add a helper (__name) to inline functions that the page does not have.
    const script = `(async () => {
      const load = async (b64) => {
        const img = new Image();
        img.src = 'data:image/png;base64,' + b64;
        await img.decode();
        const cv = document.createElement('canvas');
        cv.width = 160;
        cv.height = 100;
        const g = cv.getContext('2d');
        g.drawImage(img, 0, 0, 160, 100);
        return g.getImageData(0, 0, 160, 100).data;
      };
      const d1 = await load(${JSON.stringify(a.toString('base64'))});
      const d2 = await load(${JSON.stringify(c.toString('base64'))});
      let sum = 0;
      for (let i = 0; i < d1.length; i++) if (i % 4 !== 3) sum += Math.abs(d1[i] - d2[i]);
      return sum / ((d1.length / 4) * 3);
    })()`;
    return (await p.evaluate(script)) as number;
  } finally {
    await p.close();
  }
}
const ack = async (page: Page) => {
  await page
    .locator('input[type=file], button:has-text("I understand")')
    .first()
    .waitFor({ timeout: 30000 });
  const b = page.getByRole('button', { name: 'I understand' });
  if (await b.count()) await b.tap().catch(() => b.click()); // tap works on touch contexts only
};
const open = async (page: Page) => {
  await page.goto(TOOL);
  await ack(page);
};
const importFile = async (page: Page, file: string | { name: string; buffer: Buffer }) => {
  await page.setInputFiles(
    'input[type=file]',
    typeof file === 'string'
      ? file
      : { name: file.name, mimeType: 'application/zip', buffer: file.buffer },
  );
};
const play = async (page: Page) => {
  await page
    .getByRole('button', { name: /^Play( |$)/ })
    .first()
    .click();
  await started(page);
  await page.waitForTimeout(2500);
};
const closeGame = async (page: Page) => {
  await page.getByRole('button', { name: 'Close game' }).first().click();
  const leave = page.getByRole('button', { name: 'Leave game' });
  if (
    await leave.waitFor({ timeout: 2000 }).then(
      () => true,
      () => false,
    )
  )
    await leave.click();
  await page.locator('iframe.rp-frame').waitFor({ state: 'detached', timeout: 15000 });
};
const stage = (page: Page) => page.locator('.rp-panel h2').first();

async function newContext(
  browser: import('playwright').Browser,
  options: import('playwright').BrowserContextOptions = {},
): Promise<BrowserContext> {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 800 }, ...options });
  ctx.on('request', (r) => {
    requestCount++;
    const u = r.url();
    if (!u.startsWith(ORIGIN) && !/^(blob|data|about):/.test(u)) offOrigin.push(u);
  });
  return ctx;
}

async function runBrowser(kind: 'chromium' | 'webkit'): Promise<void> {
  const b = kind;
  const browser = await (kind === 'webkit' ? webkit : chromium).launch();
  try {
    // 1. Import and reach the main menu with each of the four test archives.
    for (const [name, path] of Object.entries(files)) {
      await check(b, `import and reach menu: ${name}`, async () => {
        const ctx = await newContext(browser);
        try {
          const page = await ctx.newPage();
          const errors: string[] = [];
          page.on('pageerror', (e) => errors.push(e.message.slice(0, 120)));
          await open(page);
          const t0 = Date.now();
          await importFile(page, path);
          await page
            .getByRole('button', { name: /^Play( |$)/ })
            .first()
            .waitFor({ timeout: 120000 });
          const t1 = Date.now();
          const t2 = Date.now();
          await page
            .getByRole('button', { name: /^Play( |$)/ })
            .first()
            .click();
          await started(page);
          const startMs = Date.now() - t2;
          await page.waitForTimeout(2500);
          await page.screenshot({ path: join(SHOTS, `${b}-${name}-menu.png`) });
          // advance: generic clicks must change the picture
          const before = await shot(page);
          await click(page, 0.057, 0.431, 2000);
          for (let i = 0; i < 6; i++) await click(page, 0.6, 0.5, 500);
          const after = await shot(page);
          if (before.equals(after)) throw new Error('picture did not change after clicks');
          if (await stage(page).count())
            throw new Error(`stopped: ${await stage(page).innerText()}`);
          if (errors.length) throw new Error(`page errors: ${errors[0]}`);
          timings[`${b} ${name} import ms`] = t1 - t0;
          timings[`${b} ${name} start ms`] = startMs;
          return `import ${t1 - t0} ms, start ${startMs} ms`;
        } finally {
          await ctx.close();
        }
      });
    }

    // 2. Full flow on The Question's web export, then offline, other tools, launch x3.
    const ctx = await newContext(browser);
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message.slice(0, 120)));
    let flowOk = true;
    let menuShot: Buffer = Buffer.alloc(0);
    await check(b, 'question web export: menu, dialogue, choice, save', async () => {
      await open(page);
      await importFile(page, files['question-web']);
      await page
        .getByRole('button', { name: /^Play( |$)/ })
        .first()
        .waitFor({ timeout: 120000 });
      await play(page);
      menuShot = await shot(page);
      await click(page, 0.057, 0.431, 2500);
      for (let i = 0; i < 12; i++) await click(page, 0.6, 0.5, 600);
      await click(page, 0.5, 0.395, 1500); // first choice
      for (let i = 0; i < 4; i++) await click(page, 0.6, 0.5, 600);
      await page.waitForTimeout(1500);
      await page.locator('iframe.rp-frame').focus();
      await page.keyboard.press('Escape');
      await page.waitForTimeout(1200);
      await click(page, 0.394, 0.43, 1500); // save slot 1
      await page.waitForTimeout(1500);
      await page.screenshot({ path: join(SHOTS, `${b}-question-saved.png`) });
    }).then(() => undefined);
    flowOk = rows[rows.length - 1]?.ok ?? false;

    let savedShot: Buffer | null = null;
    if (flowOk) {
      // picture of the saved game state: the game menu is open, so close it and sample the dialogue.
      await page.keyboard.press('Escape');
      await page.waitForTimeout(1500);
      savedShot = await shot(page);
    }
    await check(b, 'reload mid-game: prompt, no auto-launch, save still loads', async () => {
      await page.reload();
      await page.waitForTimeout(1500);
      const text = await page.locator('.rp-panel').first().innerText();
      if (!/closed unexpectedly/.test(text)) throw new Error(`no prompt: ${text.slice(0, 80)}`);
      if (await page.locator('iframe.rp-frame').count()) throw new Error('game auto-launched');
      await page.getByRole('button', { name: 'Retry' }).click();
      await started(page);
      await page.waitForTimeout(3000);
      await click(page, 0.057, 0.465, 1500); // Load
      await click(page, 0.394, 0.43, 3000); // slot 1
      await page.mouse.move(2, 2);
      await page.waitForTimeout(1500);
      const now = await shot(page);
      if (!savedShot) throw new Error('no reference picture');
      const same = await imageDiff(ctx, now, savedShot);
      const other = await imageDiff(ctx, now, menuShot);
      await page.screenshot({ path: join(SHOTS, `${b}-question-loaded.png`) });
      if (same > 3 || same * 4 > other)
        throw new Error(
          `loaded picture differs from the saved one (diff ${same.toFixed(1)}, vs menu ${other.toFixed(1)})`,
        );
      return `diff to saved ${same.toFixed(1)}, to the menu ${other.toFixed(1)} (of 255)`;
    });
    await check(
      b,
      'backup: export saves, remove game and saves, import, restore, load',
      async () => {
        if (!flowOk || !savedShot) throw new Error('the flow before did not finish');
        await closeGame(page);
        const actions = () => page.getByRole('button', { name: /^Actions for/ }).first();
        await actions().click();
        const [download] = await Promise.all([
          page.waitForEvent('download', { timeout: 20000 }),
          page.getByRole('menuitem', { name: 'Back up saves' }).click(),
        ]);
        const backupPath = join(SHOTS, `${b}-saves-backup.zip`);
        await download.saveAs(backupPath);
        if (!/\.zip$/i.test(download.suggestedFilename())) throw new Error('backup is not a zip');
        const size = readFileSync(backupPath).length;
        if (size < 200) throw new Error(`backup too small: ${size} bytes`);

        await actions().click();
        await page.getByRole('menuitem', { name: /^Remove/ }).click();
        const dlg = page.locator('[aria-labelledby="rp-rm-title"]');
        await dlg.getByText('Also delete saves for this game').click();
        await dlg.getByRole('button', { name: 'Remove', exact: true }).click();
        await page.getByText('No games yet.').waitFor({ timeout: 20000 });

        await importFile(page, files['question-web']);
        await page
          .getByRole('button', { name: /^Play( |$)/ })
          .first()
          .waitFor({ timeout: 120000 });
        await actions().click();
        await page.getByRole('menuitem', { name: 'Restore saves' }).click();
        await page.locator('input[type=file]').nth(2).setInputFiles(backupPath);
        await page
          .getByRole('alertdialog', { name: 'Restore saves' })
          .getByRole('button', { name: 'Restore', exact: true })
          .click();
        await page
          .getByText(/Restored/i)
          .first()
          .waitFor({ timeout: 20000 });

        await play(page);
        await click(page, 0.057, 0.465, 1500); // Load
        await click(page, 0.394, 0.43, 3000); // slot 1
        await page.mouse.move(2, 2);
        await page.waitForTimeout(1500);
        const now = await shot(page);
        const same = await imageDiff(ctx, now, savedShot);
        const other = await imageDiff(ctx, now, menuShot);
        if (same > 3 || same * 4 > other)
          throw new Error(
            `restored save differs (diff ${same.toFixed(1)}, vs menu ${other.toFixed(1)})`,
          );
        return `backup ${size} bytes; diff to saved ${same.toFixed(1)}, to the menu ${other.toFixed(1)}`;
      },
    );
    await check(b, 'offline: relaunch the game', async () => {
      await closeGame(page).catch(async () => {
        await page.goto(TOOL);
      });
      await page.evaluate(() => navigator.serviceWorker.ready.then(() => 0));
      await ctx.setOffline(true);
      await page.reload();
      await ack(page);
      await play(page);
      if (await stage(page).count())
        throw new Error(`stopped offline: ${await stage(page).innerText()}`);
    });
    await check(b, 'offline: Branding still loads', async () => {
      await page.goto(`${APP}#/tools/branding`);
      await page.waitForTimeout(1500);
      const len = (await page.locator('body').innerText()).length;
      if (len < 40) throw new Error('page nearly empty');
      await page.goto(APP);
      await page.waitForTimeout(500);
    });
    await ctx.setOffline(false);
    await check(b, 'launch three times in a row after closing', async () => {
      await open(page);
      const ms: number[] = [];
      for (let i = 0; i < 3; i++) {
        const t = Date.now();
        await page
          .getByRole('button', { name: /^Play( |$)/ })
          .first()
          .click();
        await started(page).catch(async (e) => {
          await page.screenshot({ path: join(SHOTS, `${b}-relaunch-${i + 1}.png`) });
          throw new Error(
            `launch ${i + 1} of 3 did not start: ${(e as Error).message.split('\n')[0]}`,
          );
        });
        ms.push(Date.now() - t);
        await page.waitForTimeout(800);
        await closeGame(page);
      }
      timings[`${b} relaunch ms`] = ms.join('/');
      return `starts ${ms.join(' / ')} ms`;
    });
    await check(b, 'forced abort: stopped screen and working Retry', async () => {
      await page
        .getByRole('button', { name: /^Play( |$)/ })
        .first()
        .click();
      await started(page);
      const fr = page.frames().find((f) => f !== page.mainFrame());
      if (!fr) throw new Error('no game frame');
      await fr.evaluate(() => {
        // `abort` is the runtime's own function: it calls Module.onAbort and throws.
        try {
          (window as unknown as { abort: (m: string) => void }).abort('drill');
        } catch {
          /* expected */
        }
      });
      await stage(page).waitFor({ timeout: 15000 });
      const title = await stage(page).innerText();
      if (!/stopped/i.test(title)) throw new Error(`screen says "${title}"`);
      await page.getByRole('button', { name: 'Retry' }).click();
      await started(page);
      if (await stage(page).count()) throw new Error('still stopped after Retry');
      await closeGame(page);
    });
    await check(b, 'another tool opens after the game', async () => {
      await page.goto(`${APP}#/tools/image-cropping`);
      await page.waitForTimeout(1500);
      const len = (await page.locator('body').innerText()).length;
      if (len < 40) throw new Error('page nearly empty');
    });
    if (errors.length) record(b, 'no uncaught page errors', false, errors[0]);
    else record(b, 'no uncaught page errors', true);
    await ctx.close();

    // 3b. Leave-game confirmation.
    {
      const c = await newContext(browser);
      const p = await c.newPage();
      const modal = p.locator('dialog.leave[open]');
      const hashNow = () => p.evaluate(() => location.hash);
      const gameRunning = async () => (await p.locator('iframe.rp-frame').count()) === 1;
      const sidebarTool = (name: string) =>
        p.locator('nav[aria-label="Tools"]').getByText(name, { exact: true }).first();
      const expectModal = async () => {
        await modal.waitFor({ timeout: 5000 });
        if ((await modal.count()) !== 1) throw new Error('modals stacked');
      };
      await check(b, 'leave: set up a running game', async () => {
        await open(p);
        await importFile(p, files['fixture-inzip']);
        await p
          .getByRole('button', { name: /^Play( |$)/ })
          .first()
          .waitFor({ timeout: 120000 });
        await play(p);
      });
      await check(b, 'leave: X shows the modal, Stay keeps the game running', async () => {
        const before = await shot(p);
        await p.getByRole('button', { name: 'Close game' }).first().click();
        await expectModal();
        const focused = await p.evaluate(() => document.activeElement?.textContent);
        if (focused !== 'Stay') throw new Error(`focus is on "${focused}"`);
        for (const [scheme, vp] of [
          ['light', { width: 390, height: 780 }],
          ['dark', { width: 390, height: 780 }],
          ['light', { width: 1100, height: 800 }],
          ['dark', { width: 1100, height: 800 }],
        ] as const) {
          await p.emulateMedia({ colorScheme: scheme });
          await p.setViewportSize(vp);
          await p.waitForTimeout(200);
          await p.screenshot({ path: join(SHOTS, `${b}-leave-${scheme}-${vp.width}.png`) });
        }
        await p.emulateMedia({ colorScheme: null });
        await p.setViewportSize({ width: 1100, height: 800 });
        await p.keyboard.press('Escape');
        await p.waitForTimeout(300);
        if (await modal.count()) throw new Error('Esc did not close the modal');
        if (!(await gameRunning())) throw new Error('game gone after Stay');
        await p.getByRole('button', { name: 'Close game' }).first().click();
        await expectModal();
        await p.mouse.click(3, 3); // backdrop
        await p.waitForTimeout(300);
        if (await modal.count()) throw new Error('backdrop did not close the modal');
        await p.waitForTimeout(500);
        const after = await shot(p);
        if ((await imageDiff(c, before, after)) > 25) throw new Error('game state changed');
        if (await stage(p).count()) throw new Error('game stopped');
      });
      await check(
        b,
        'leave: menu tool change asks, Stay keeps hash and game, Leave navigates',
        async () => {
          await sidebarTool('Branding').click();
          await expectModal();
          await p.getByRole('button', { name: 'Stay' }).click();
          await p.waitForTimeout(400);
          if (!(await hashNow()).includes('renpy-player'))
            throw new Error(`hash ${await hashNow()}`);
          if (!(await gameRunning())) throw new Error('game gone');
          await sidebarTool('Branding').click();
          await expectModal();
          await p.getByRole('button', { name: 'Leave game' }).click();
          await p.waitForFunction(() => location.hash.includes('branding'), null, {
            timeout: 15000,
          });
          if (await modal.count()) throw new Error('modal still open');
        },
      );
      await check(b, 'leave: no modal with no game running', async () => {
        await sidebarTool("Ren'Py Player").click();
        await p.waitForFunction(() => location.hash.includes('renpy-player'), null, {
          timeout: 15000,
        });
        await p.waitForTimeout(500);
        await sidebarTool('Branding').click();
        await p.waitForFunction(() => location.hash.includes('branding'), null, { timeout: 15000 });
        if (await modal.count()) throw new Error('modal shown');
      });
      await check(
        b,
        'leave: browser Back asks, Stay restores the hash, Leave goes back',
        async () => {
          await sidebarTool("Ren'Py Player").click();
          await p
            .getByRole('button', { name: /^Play( |$)/ })
            .first()
            .waitFor({ timeout: 30000 });
          await play(p);
          const before = await p.evaluate(() => [history.length, history.state?.idx]);
          await p.goBack();
          await expectModal();
          await p.getByRole('button', { name: 'Stay' }).click();
          await p.waitForTimeout(400);
          const after = await p.evaluate(() => [history.length, history.state?.idx]);
          if (JSON.stringify(before) !== JSON.stringify(after))
            throw new Error(`history changed by Stay: ${before} -> ${after}`);
          // The entry before the game must still be there: Back again, Leave, lands on it.
          await p.goBack();
          await expectModal();
          await p.getByRole('button', { name: 'Leave game' }).click();
          await p.waitForFunction(() => !location.hash.includes('renpy-player'), null, {
            timeout: 15000,
          });
          await p.goForward();
          await p.waitForFunction(() => location.hash.includes('renpy-player'), null, {
            timeout: 15000,
          });
          await p
            .getByRole('button', { name: /^Play( |$)/ })
            .first()
            .waitFor();
          await play(p);
          if (!(await hashNow()).includes('renpy-player'))
            throw new Error(`hash ${await hashNow()}`);
          if (!(await gameRunning())) throw new Error('game gone');
          await p.evaluate(() => (location.hash = '#/tools/branding'));
          await expectModal();
          await p.getByRole('button', { name: 'Leave game' }).click();
          await p.waitForFunction(() => location.hash.includes('branding'), null, {
            timeout: 15000,
          });
          await p.waitForTimeout(500);
          if (await p.locator('iframe.rp-frame').count()) throw new Error('game still mounted');
        },
      );
      await check(b, 'leave: two quick navigations never stack modals', async () => {
        await sidebarTool("Ren'Py Player").click();
        await p
          .getByRole('button', { name: /^Play( |$)/ })
          .first()
          .waitFor({ timeout: 30000 });
        await play(p);
        await p.evaluate(() => {
          location.hash = '#/settings';
          location.hash = '#/tools/branding';
        });
        await expectModal();
        await p.waitForTimeout(500);
        if ((await p.locator('dialog.leave').count()) !== 1) throw new Error('stacked');
        await p.getByRole('button', { name: 'Stay' }).click();
        await p.waitForTimeout(400);
        if (!(await gameRunning())) throw new Error('game gone');
        if (await modal.count()) throw new Error('second modal appeared');
      });
      await check(b, 'leave: X then Leave returns to the list', async () => {
        await p.getByRole('button', { name: 'Close game' }).first().click();
        await expectModal();
        await p.getByRole('button', { name: 'Leave game' }).click();
        await p.locator('iframe.rp-frame').waitFor({ state: 'detached', timeout: 15000 });
        await p
          .getByRole('button', { name: /^Play( |$)/ })
          .first()
          .waitFor({ timeout: 10000 });
      });
      await check(
        b,
        'leave: stopped screen exits without a modal and releases the guard',
        async () => {
          await play(p);
          const fr = p.frames().find((f) => f !== p.mainFrame());
          if (!fr) throw new Error('no game frame');
          await fr.evaluate(() => {
            try {
              (window as unknown as { abort: (m: string) => void }).abort('drill');
            } catch {
              /* expected */
            }
          });
          await stage(p).waitFor({ timeout: 15000 });
          await sidebarTool('Branding').click();
          await p.waitForFunction(() => location.hash.includes('branding'), null, {
            timeout: 15000,
          });
          if (await modal.count()) throw new Error('modal on stopped screen');
          await sidebarTool("Ren'Py Player").click();
          await p
            .getByRole('button', { name: /^Play( |$)/ })
            .first()
            .waitFor({ timeout: 30000 });
          await play(p);
          await fr.evaluate(() => 0).catch(() => undefined);
          const f2 = p.frames().find((f) => f !== p.mainFrame());
          await f2?.evaluate(() => {
            try {
              (window as unknown as { abort: (m: string) => void }).abort('drill');
            } catch {
              /* expected */
            }
          });
          await stage(p).waitFor({ timeout: 15000 });
          await p.getByRole('button', { name: 'Back to list' }).click();
          await p
            .getByRole('button', { name: /^Play( |$)/ })
            .first()
            .waitFor({ timeout: 10000 });
          if (await modal.count()) throw new Error('modal on stopped screen X');
        },
      );
      await c.close();
    }

    // 3. Broken input: readable errors, app stays usable.
    const bad: [string, { name: string; buffer: Buffer }][] = [
      ['broken (truncated) zip', { name: 'broken.zip', buffer: junk.broken }],
      ['renamed photo', { name: 'photo.zip', buffer: junk.photo }],
      ['desktop distribution zip', { name: 'MyGame-1.0-pc.zip', buffer: junk.desktop }],
    ];
    for (const [label, f] of bad) {
      await check(b, `reject ${label} with a readable error`, async () => {
        const c = await newContext(browser);
        try {
          const p = await c.newPage();
          await open(p);
          await importFile(p, f);
          const err = p.locator('.rp-error');
          await err.waitFor({ timeout: 60000 });
          const msg = await err.innerText();
          if (msg.trim().length < 15) throw new Error(`message too short: "${msg}"`);
          if ((await p.locator('.rp-game').count()) !== 0) throw new Error('a game was listed');
          await importFile(p, files['fixture-inzip']);
          await p
            .getByRole('button', { name: /^Play( |$)/ })
            .first()
            .waitFor({ timeout: 90000 });
          return `"${msg.slice(0, 90)}"`;
        } finally {
          await c.close();
        }
      });
    }

    // 2b. Play experience: immersive mode, the touch menu button, resizing while a game runs.
    await check(b, 'immersive: header hidden, game fills the screen, toggles back', async () => {
      const c = await newContext(browser);
      try {
        const p = await c.newPage();
        await open(p);
        await importFile(p, files['fixture-inzip']);
        await p
          .getByRole('button', { name: /^Play( |$)/ })
          .first()
          .waitFor({ timeout: 90000 });
        await play(p);
        const header = p.locator('.tool-header');
        if (!(await header.isVisible())) throw new Error('header hidden before immersive');
        await p.getByRole('button', { name: 'Fill the screen' }).click();
        await p.waitForTimeout(500);
        if (await header.isVisible()) throw new Error('header still visible in immersive mode');
        const vh = p.viewportSize()!.height;
        const box = await frameBox(p);
        if (box.y > 8 || box.y + box.height < vh - 60)
          throw new Error(`game does not fill the screen: y ${box.y}, h ${box.height}, vh ${vh}`);
        // Real fullscreen sits above the whole page (the toggle or Esc leaves it); otherwise the
        // tools menu must stay reachable: a sidebar on desktop widths, the menu button elsewhere.
        const fs = await p.evaluate(() => !!document.fullscreenElement);
        const nav =
          fs ||
          (await p.getByRole('button', { name: 'Open tools menu' }).isVisible()) ||
          (await p.getByRole('navigation', { name: 'Tools' }).isVisible());
        if (!nav) throw new Error('no way to reach the tools menu in immersive mode');
        await p.screenshot({ path: join(SHOTS, `${b}-immersive.png`) });
        await p.getByRole('button', { name: 'Show the header' }).click();
        await p.waitForTimeout(500);
        if (!(await header.isVisible())) throw new Error('header did not come back');
        await p.getByRole('button', { name: 'Fill the screen' }).click();
        await p.waitForTimeout(500);
        await closeGame(p); // the Leave dialog must be visible above fullscreen
        await p.waitForTimeout(500);
        if (!(await header.isVisible())) throw new Error('immersive stuck after leaving the game');
      } finally {
        await c.close();
      }
    });

    await check(
      b,
      'touch: Game menu button opens the game menu; resize keeps the game',
      async () => {
        const c = await newContext(browser, {
          viewport: { width: 390, height: 844 },
          hasTouch: true,
          isMobile: true,
        });
        try {
          const p = await c.newPage();
          await open(p);
          await importFile(p, files['question-inzip']);
          await p
            .getByRole('button', { name: /^Play( |$)/ })
            .first()
            .waitFor({ timeout: 120000 });
          await play(p);
          const rotate = p.locator('.rp-rotate');
          if (!(await rotate.isVisible())) throw new Error('no rotate hint in portrait');
          await p.getByRole('button', { name: 'Dismiss hint' }).click();
          const btn = p.getByRole('button', { name: 'Game menu' });
          if (!(await btn.isVisible())) {
            if (kind === 'webkit')
              return 'Game menu button hidden (no coarse pointer in this WebKit)';
            throw new Error('no Game menu button on a touch device');
          }
          await click(p, 0.057, 0.431, 2500); // Start
          for (let i = 0; i < 4; i++) await click(p, 0.6, 0.5, 600);
          const before = await shot(p);
          await btn.click();
          await p.waitForTimeout(1500);
          const after = await shot(p);
          const d = await imageDiff(c, before, after);
          if (d < 5) throw new Error(`the game menu did not open (diff ${d.toFixed(1)})`);
          await btn.click();
          await p.waitForTimeout(800);
          for (const [w, h] of [
            [720, 844],
            [844, 390],
            [390, 844],
          ] as const) {
            await p.setViewportSize({ width: w, height: h });
            await p.waitForTimeout(1200);
            const fb = await frameBox(p);
            if (fb.x + fb.width > w + 1 || fb.y + fb.height > h + 1)
              throw new Error(`frame ${fb.width}x${fb.height} exceeds ${w}x${h}`);
            if (await p.locator('.rp-panel h2').count())
              throw new Error(`game stopped at ${w}x${h}`);
            const cw = await p
              .frameLocator('iframe.rp-frame')
              .locator('#canvas')
              .evaluate((el) => (el as HTMLCanvasElement).getBoundingClientRect().width);
            if (cw < 100) throw new Error(`canvas collapsed at ${w}x${h}`);
          }
          return `menu diff ${d.toFixed(1)}`;
        } finally {
          await c.close();
        }
      },
    );

    // 3a. Import polish: a game built with another 8.x asks first; several zips in one go.
    await check(
      b,
      'other 8.x version: Cancel keeps it out, Try anyway imports it with a badge',
      async () => {
        const c = await newContext(browser);
        try {
          const p = await c.newPage();
          await open(p);
          await importFile(p, otherVersionZip());
          const ask = p.getByRole('alertdialog', { name: "Other Ren'Py version" });
          await ask.waitFor({ timeout: 30000 });
          if (!/8\.5\.0/.test(await ask.innerText())) throw new Error('version not shown');
          await ask.getByRole('button', { name: 'Cancel' }).click();
          await p.waitForTimeout(800);
          if ((await p.locator('.rp-game').count()) !== 0) throw new Error('cancelled but listed');
          await importFile(p, otherVersionZip());
          await ask.waitFor({ timeout: 30000 });
          await ask.getByRole('button', { name: 'Try anyway' }).click();
          await p.locator('.rp-game').first().waitFor({ timeout: 60000 });
          if (!/8\.5\.0/.test(await p.locator('.rp-game').first().innerText()))
            throw new Error('no version badge on the card');
        } finally {
          await c.close();
        }
      },
    );

    await check(
      b,
      'batch: three files in one go, the broken one reports and the rest import',
      async () => {
        const c = await newContext(browser);
        try {
          const p = await c.newPage();
          await open(p);
          const pay = (name: string, buffer: Buffer) => ({
            name,
            mimeType: 'application/zip',
            buffer,
          });
          await p.setInputFiles('input[type=file]', [
            pay('one.zip', readFileSync(files['fixture-inzip'])),
            pay('broken.zip', junk.broken),
            pay('two.zip', readFileSync(files['question-inzip'])),
          ]);
          await p.waitForFunction(() => document.querySelectorAll('.rp-game').length === 2, null, {
            timeout: 120000,
          });
          const results = await p.locator('.rp-results').innerText();
          if (/Already/.test(results) || (results.match(/Imported/g) ?? []).length !== 2)
            throw new Error(`new files must read as Imported: ${results}`);
          if (!/broken\.zip/.test(results))
            throw new Error(`no result line for the broken file: ${results}`);
          return results.replace(/\s+/g, ' ').slice(0, 120);
        } finally {
          await c.close();
        }
      },
    );

    await check(b, 'drop: a non-zip file ends in a readable line, a zip imports', async () => {
      const c = await newContext(browser);
      try {
        const p = await c.newPage();
        await open(p);
        const dropFiles = (items: { name: string; text: string }[]) =>
          p.evaluate((list) => {
            const dt = new DataTransfer();
            for (const i of list) dt.items.add(new File([i.text], i.name));
            const lib = document.querySelector('.rp-lib')!;
            lib.dispatchEvent(
              new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true }),
            );
            lib.dispatchEvent(
              new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }),
            );
          }, items);
        await dropFiles([{ name: 'notes.txt', text: 'hello' }]);
        await p.locator('.rp-error, .rp-results').first().waitFor({ timeout: 15000 });
        const text = await p.locator('.rp-lib').innerText();
        if (!/ZIP archive/i.test(text))
          throw new Error(`no readable message: ${text.slice(0, 120)}`);
        if (await p.locator('.rp-lib.rp-drop').count()) throw new Error('drop state stuck');
      } finally {
        await c.close();
      }
    });

    // 3b. Remove: the game leaves the list and nothing is kept (also where OPFS is unusable and
    // the game lives in IndexedDB, as in Playwright's WebKit).
    await check(b, 'remove: the game leaves the list and stays gone after a reload', async () => {
      const c = await newContext(browser);
      try {
        const p = await c.newPage();
        await open(p);
        await importFile(p, files['fixture-inzip']);
        await p
          .getByRole('button', { name: /^Play( |$)/ })
          .first()
          .waitFor({ timeout: 90000 });
        await p.getByRole('button', { name: /^Actions for/ }).click();
        await p.getByRole('menuitem', { name: /^Remove/ }).click();
        await p
          .locator('[aria-labelledby="rp-rm-title"]')
          .getByRole('button', { name: 'Remove', exact: true })
          .click();
        await p.waitForFunction(() => document.querySelectorAll('.rp-game').length === 0, null, {
          timeout: 15000,
        });
        if (await p.locator('.rp-error').count())
          throw new Error(await p.locator('.rp-error').innerText());
        await p.reload();
        await p.getByText('No games yet.').waitFor({ timeout: 15000 });
      } finally {
        await c.close();
      }
    });

    // 4. Reload in the middle of an import.
    await check(b, 'reload mid-import: no half-imported game', async () => {
      const c = await newContext(browser);
      try {
        const p = await c.newPage();
        await open(p);
        await p.evaluate(() => {
          new MutationObserver((_, o) => {
            if (document.querySelector('.rp-progress')) {
              o.disconnect();
              setTimeout(() => location.reload(), 0);
            }
          }).observe(document.body, { childList: true, subtree: true });
        });
        await importFile(p, files['question-web']);
        await p.waitForLoadState('load');
        await p.waitForTimeout(2500);
        const n = await p.locator('.rp-game').count();
        if (n !== 0) throw new Error(`${n} game(s) listed after the interrupted import`);
        const text = await p.locator('.rp').innerText();
        if (/interrupted/.test(text)) return 'list empty, "import interrupted" notice shown';
        // Playwright's WebKit does not keep a localStorage write made milliseconds before the reload,
        // so the marker is gone there; the half-import itself is still absent (checked above).
        if (kind === 'webkit')
          return 'list empty; notice not shown (WebKit dropped the unflushed marker)';
        throw new Error('no "import interrupted" notice');
      } finally {
        await c.close();
      }
    });
  } finally {
    await browser.close();
  }
}

const server = await preview({ preview: { port: PORT, strictPort: true } });
try {
  for (const k of ['chromium', 'webkit'] as const) if (!wanted || wanted === k) await runBrowser(k);
} finally {
  await server.close();
}

const originOk = offOrigin.length === 0;
record(
  'all',
  `no request left the origin (${requestCount} requests)`,
  originOk,
  offOrigin.slice(0, 3).join(' '),
);
console.log('\n| browser | case | result |\n| --- | --- | --- |');
for (const r of rows)
  console.log(`| ${r.browser} | ${r.name} | ${r.ok ? 'PASS' : 'FAIL'} ${r.detail} |`);
writeFileSync(join(BUILD, 'inspect-report.json'), JSON.stringify({ rows, timings }, null, 1));
process.exit(rows.every((r) => r.ok) ? 0 : 1);
