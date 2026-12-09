// Agent helper: serves the production build, screenshots mobile + desktop, prints console errors.
// Usage: npm run build && npm run inspect [-- /my-pwa-tools/#/tools/image-cropping]
// Needs browsers once: npx playwright install chromium
import { mkdirSync } from 'node:fs';
import { preview } from 'vite';
import { chromium, devices } from 'playwright';

const path = process.argv[2] ?? '/my-pwa-tools/';
const port = 4173;
mkdirSync('.inspect', { recursive: true });

const server = await preview({ preview: { port, strictPort: true } });

const browser = await chromium.launch();
try {
  for (const [name, opts] of [
    ['mobile', devices['iPhone 15']],
    ['desktop', { viewport: { width: 1280, height: 800 } }],
  ] as const) {
    const ctx = await browser.newContext(opts);
    const page = await ctx.newPage();
    page.on(
      'console',
      (m) => m.type() === 'error' && console.log(`[${name}] console error:`, m.text()),
    );
    page.on('pageerror', (e) => console.log(`[${name}] page error:`, e.message));
    await page.goto(`http://localhost:${port}${path}`);
    await page.waitForTimeout(800);
    await page.screenshot({ path: `.inspect/${name}.png` });
    console.log(`[${name}] screenshot: .inspect/${name}.png`);
    await ctx.close();
  }
} finally {
  await browser.close();
  await server.close();
}
