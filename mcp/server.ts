// MCP server for My PWA Tools (stdio). Lets an AI agent drive the page running under `npm run dev`.
// stdout belongs to the MCP protocol: log to stderr only. See docs/mcp.md.
import { parseArgs } from 'node:util';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import type { Browser, Page } from 'playwright';
import { z } from 'zod';
import { AGENT_PORT } from '../src/agent/protocol';
import type { Snapshot } from '../src/tools/disk-analyzer/types';
import { resolveAllowed } from './allow';
import { wsBridge } from './bridge';
import { scanDemo, scanPath, summarize } from './diskScan';

const { values: args } = parseArgs({
  options: {
    allow: { type: 'string', multiple: true },
    port: { type: 'string' },
    origin: { type: 'string', multiple: true },
    url: { type: 'string' },
    playwright: { type: 'boolean' },
    headed: { type: 'boolean' },
  },
});
const allowed = [
  ...(args.allow ?? []),
  ...(process.env.MY_PWA_TOOLS_ALLOW?.split(';').filter(Boolean) ?? []),
];
const port = Number(args.port ?? AGENT_PORT);
const origins = args.origin ?? ['http://localhost:5173', 'http://127.0.0.1:5173'];
const appUrl = args.url ?? `${origins[0]}/my-pwa-tools/`;
const bridge = wsBridge({ port, origins });
const added = new Set<string>();
let lastScan: Snapshot | null = null;

// --playwright: open our own browser on the app, so an agent can test with nobody at the keyboard.
let browser: Browser | null = null;
let page: Page | null = null;
async function openBrowser() {
  const { chromium } = await import('playwright');
  browser = await chromium.launch({ headless: !args.headed });
  page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const url = new URL(appUrl);
  url.searchParams.set('agentPort', String(port));
  await page.goto(url.href);
}
const ready = args.playwright
  ? openBrowser().catch((e: Error) =>
      console.error(`[my-pwa-tools] Playwright could not open ${appUrl}: ${e.message}`),
    )
  : Promise.resolve();

const server = new McpServer({ name: 'my-pwa-tools', version: '0.1.0' });
const json = (data: unknown) => ({
  content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
});

/** Waits briefly for the page: it reconnects every few seconds after the server starts. */
async function pageRequest(command: string, a: Record<string, unknown> = {}, timeoutMs?: number) {
  await ready;
  await bridge.waitForPage(12_000);
  return bridge.request(command, a, timeoutMs);
}

async function publish(snap: Snapshot) {
  lastScan = snap;
  if (!bridge.connected()) return { updatedPage: false, note: 'No page connected.' };
  return (await bridge.request('disk-analyzer.importScan', { snapshot: snap }, 120_000)) as object;
}

server.registerTool(
  'app_status',
  { description: 'Is the page connected, which tool is open, and which folders may be scanned.' },
  async () => {
    await ready;
    await bridge.waitForPage(3000);
    return json({
      pageConnected: bridge.connected(),
      problem: bridge.problem(),
      allowedFolders: allowed,
      app: bridge.connected() ? await bridge.request('shell.status') : null,
    });
  },
);

server.registerTool(
  'select_tool',
  {
    description: 'Open a tool in the app, for example "disk-analyzer".',
    inputSchema: { tool: z.string().describe('Tool id, see app_status') },
  },
  async ({ tool }) => json(await pageRequest('shell.selectTool', { tool })),
);

server.registerTool(
  'set_follow',
  {
    description:
      'Whether the page follows along with agent actions. When false, work still happens and is saved but the view does not change.',
    inputSchema: { enabled: z.boolean() },
  },
  async ({ enabled }) => json(await pageRequest('shell.setFollow', { enabled })),
);

server.registerTool(
  'disk_add_folder',
  {
    description:
      'Disk Analyzer: add a folder (absolute path, inside an allowed folder) to this session.',
    inputSchema: { path: z.string() },
  },
  async ({ path }) => {
    added.add(await resolveAllowed(path, allowed));
    return json({ folders: [...added] });
  },
);

server.registerTool(
  'disk_list_folders',
  { description: 'Disk Analyzer: allowed, added and browser-remembered folders.' },
  async () =>
    json({
      allowed,
      added: [...added],
      rememberedInBrowser: bridge.connected()
        ? await bridge.request('disk-analyzer.listFolders')
        : null,
    }),
);

server.registerTool(
  'disk_scan',
  {
    description:
      'Disk Analyzer: scan a folder by path (read-only), show it in the page and return a summary. The folder must be inside an allowed folder.',
    inputSchema: { path: z.string() },
  },
  async ({ path }, extra) => {
    const real = await resolveAllowed(path, allowed);
    added.add(real);
    await ready;
    await bridge.waitForPage(3000);
    const token = extra._meta?.progressToken;
    const snap = await scanPath(
      real,
      bridge,
      (p) => {
        if (token !== undefined)
          void extra.sendNotification({
            method: 'notifications/progress',
            params: {
              progressToken: token,
              progress: p.files,
              message: `${p.stage}: ${p.files} files`,
            },
          });
      },
      extra.signal,
    );
    const page = await publish(snap);
    return json({ ...summarize(snap), page });
  },
);

server.registerTool(
  'disk_request_folder',
  {
    description:
      'Disk Analyzer: ask the person to choose a folder in the page (needs their click), then return the scan summary. Waits up to 5 minutes.',
  },
  async () => {
    try {
      lastScan = (await pageRequest('disk-analyzer.requestFolder', {}, 300_000)) as Snapshot;
    } catch (e) {
      void bridge.request('disk-analyzer.cancelRequestFolder').catch(() => undefined);
      throw e;
    }
    return json(summarize(lastScan));
  },
);

server.registerTool(
  'disk_load_demo',
  { description: 'Disk Analyzer: load the synthetic demo drive into the page.' },
  async () => {
    await ready;
    await bridge.waitForPage(12_000);
    const snap = await scanDemo();
    const page = await publish(snap);
    return json({ ...summarize(snap), page });
  },
);

server.registerTool(
  'disk_get_results',
  {
    description:
      'Disk Analyzer: totals and largest findings of the last scan made in this session.',
    inputSchema: {
      category: z.string().optional().describe('Category id, e.g. "dependencies"'),
      verdict: z.enum(['safe', 'probably', 'call', 'keep']).optional(),
      limit: z.number().int().min(1).max(200).optional(),
    },
  },
  async (filter) => {
    if (!lastScan) throw new Error('Nothing has been scanned yet in this session. Use disk_scan.');
    return json(summarize(lastScan, filter));
  },
);

if (args.playwright)
  server.registerTool(
    'app_screenshot',
    { description: 'Screenshot of the app in the Playwright browser.' },
    async () => {
      await ready;
      if (!page) throw new Error('The Playwright browser is not open. Is `npm run dev` running?');
      const png = await page.screenshot();
      return {
        content: [{ type: 'image' as const, data: png.toString('base64'), mimeType: 'image/png' }],
      };
    },
  );

async function shutdown() {
  bridge.close();
  await browser?.close();
  process.exit(0);
}
process.stdin.on('close', () => void shutdown());

await server.connect(new StdioServerTransport());
console.error(`[my-pwa-tools] MCP server ready. Page bridge: ws://127.0.0.1:${port}`);
