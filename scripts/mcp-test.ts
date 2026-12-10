// End-to-end check of the agent (MCP) server: a real MCP client over stdio drives a real page.
// Usage: npm run mcp:test   (starts its own dev server; needs `npx playwright install chromium` once)
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const WEB = 5199;
const BRIDGE = 8799;
const origin = `http://localhost:${WEB}`;
const appUrl = `${origin}/my-pwa-tools/`;

const fixture = mkdtempSync(join(tmpdir(), 'mcp-e2e-'));
for (const name of ['alpha-project', 'beta-project']) {
  mkdirSync(join(fixture, name, 'node_modules', 'dep'), { recursive: true });
  writeFileSync(join(fixture, name, 'package.json'), '{}');
  writeFileSync(join(fixture, name, 'node_modules', 'dep', 'index.js'), 'x'.repeat(400_000));
}

async function connect(extra: string[] = []) {
  const client = new Client({ name: 'mcp-test', version: '1.0.0' });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [
        '--import',
        'tsx',
        'mcp/server.ts',
        '--allow',
        fixture,
        '--port',
        String(BRIDGE),
      ].concat(['--origin', origin, '--url', appUrl], extra),
    }),
  );
  return client;
}

type Result = { isError?: boolean; content: { type: string; text?: string; data?: string }[] };
async function call(client: Client, name: string, args: Record<string, unknown> = {}) {
  const r = (await client.callTool({ name, arguments: args }, undefined, {
    timeout: 120_000,
  })) as Result;
  if (r.isError) throw new Error(r.content[0]?.text);
  return r.content[0]?.text ? JSON.parse(r.content[0].text) : r.content[0];
}

const step = (s: string) => console.log(`✓ ${s}`);
const vite = await createServer({ server: { port: WEB, strictPort: true } });
await vite.listen();
const browser = await chromium.launch();
let client: Client | null = null;
try {
  client = await connect();
  const page = await (
    await browser.newContext({ viewport: { width: 1440, height: 900 } })
  ).newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // Use the <input webkitdirectory> path, which Playwright can fill (the native picker it can't).
  await page.addInitScript(
    () => delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker,
  );
  await page.goto(`${appUrl}?agentPort=${BRIDGE}#/tools/image-cropping`);
  await page.locator('.collage').waitFor();

  const status = await call(client, 'app_status');
  assert.equal(status.pageConnected, true);
  assert.equal(status.app.currentTool, 'image-cropping');
  step('page connects to the MCP server');

  await call(client, 'select_tool', { tool: 'disk-analyzer' });
  await page.locator('.disk').waitFor();
  step('select_tool opens Disk Analyzer');

  await call(client, 'select_tool', { tool: 'image-cropping' });
  await page.locator('.collage').waitFor();
  const alpha = join(fixture, 'alpha-project');
  await call(client, 'disk_add_folder', { path: alpha });
  const scan = await call(client, 'disk_scan', { path: alpha });
  assert.equal(scan.page.shown, true);
  assert.ok(scan.findings.some((f: { category: string }) => f.category === 'Dependencies'));
  await page.locator('.disk .hero').waitFor();
  await page.locator('.orow-path', { hasText: 'alpha-project' }).first().waitFor();
  step('disk_scan scans a folder and the page shows the results');

  await call(client, 'set_follow', { enabled: false });
  await call(client, 'select_tool', { tool: 'image-cropping' });
  await page.locator('.collage').waitFor();
  const quiet = await call(client, 'disk_scan', { path: join(fixture, 'beta-project') });
  assert.deepEqual(quiet.page, { saved: true, shown: false });
  await page.waitForTimeout(500);
  assert.equal(await page.locator('.collage').count(), 1);
  await call(client, 'select_tool', { tool: 'disk-analyzer' });
  await page.getByRole('tab', { name: 'History' }).click();
  await page.locator('.history .orow-name', { hasText: 'beta-project' }).waitFor();
  step('with follow off the view stays put, and the scan is saved to History');

  await assert.rejects(call(client, 'disk_scan', { path: tmpdir() }), /Not allowed/);
  step('a folder outside the allowed list is refused');

  await call(client, 'set_follow', { enabled: true });
  const request = call(client, 'disk_request_folder');
  await page.locator('.agent-ask').waitFor();
  const input = page.locator('.agent-ask input[type=file]');
  assert.equal(await input.evaluate((el: HTMLInputElement) => el.webkitdirectory), true);
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Choose folder' }).click();
  await (await chooser).setFiles(fixture);
  const picked = await request;
  assert.equal(picked.files, 4);
  await page.locator('.agent-ask').waitFor({ state: 'detached' });
  step('disk_request_folder: the person picks a FOLDER in the page and the agent gets the result');

  const results = await call(client, 'disk_get_results', { category: 'dependencies' });
  assert.equal(results.matchingFindings, 2);
  step('disk_get_results filters findings');

  await call(client, 'disk_load_demo');
  await page.locator('.status.demo').waitFor();
  step('disk_load_demo shows demo data');

  await page.getByRole('button', { name: 'Select all' }).first().click();
  await page.getByRole('tab', { name: /Review/ }).click();
  await page.getByRole('button', { name: 'Printable checklist' }).click();
  await page.evaluate(() => document.body.classList.add('printing-plan'));
  await page.emulateMedia({ media: 'print' });
  assert.equal(await page.locator('.checklist li').first().isVisible(), true);
  assert.equal(await page.locator('.tabs').isVisible(), false);
  mkdirSync('.inspect', { recursive: true });
  await page.screenshot({ path: '.inspect/print-plan.png', fullPage: true });
  step('the printable checklist is what gets printed');
  assert.deepEqual(errors, []);
  await page.close();
  await client.close();

  client = await connect(['--playwright']);
  await call(client, 'select_tool', { tool: 'disk-analyzer' });
  const shot = await call(client, 'app_screenshot');
  assert.ok(shot.data.length > 1000);
  step('--playwright mode drives its own browser and returns screenshots');
  console.log('\nAll MCP checks passed.');
} finally {
  await client?.close().catch(() => undefined);
  await browser.close();
  await vite.close();
  rmSync(fixture, { recursive: true, force: true });
}
