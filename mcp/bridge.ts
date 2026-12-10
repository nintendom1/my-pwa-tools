// The server's end of the connection to the page. Everything else talks to the BrowserBridge
// interface, so another channel (Convex) can replace the WebSocket.
import { WebSocketServer, type WebSocket } from 'ws';
import type { AgentCommand, AgentReply } from '../src/agent/protocol';

export interface BrowserBridge {
  connected(): boolean;
  /** Why the bridge can't accept a page, if it can't. */
  problem(): string | null;
  waitForPage(timeoutMs: number): Promise<boolean>;
  request(command: string, args?: Record<string, unknown>, timeoutMs?: number): Promise<unknown>;
  close(): void;
}

const NOT_CONNECTED =
  'No page is connected. Start the app with `npm run dev` and open it in a browser (or run the server with --playwright).';

export function wsBridge(opts: { port: number; origins: string[] }): BrowserBridge {
  const pages: WebSocket[] = [];
  const waiting = new Map<
    string,
    { page: WebSocket; resolve: (v: unknown) => void; reject: (e: Error) => void }
  >();
  let problem: string | null = null;
  let seq = 0;

  const server = new WebSocketServer({
    host: '127.0.0.1',
    port: opts.port,
    maxPayload: 256 * 1024 * 1024,
    // Browsers always send Origin, so other websites can't connect.
    verifyClient: ({ origin }: { origin: string }) => opts.origins.includes(origin),
  });
  server.on('error', (e: NodeJS.ErrnoException) => {
    problem =
      e.code === 'EADDRINUSE'
        ? `Port ${opts.port} is in use, probably by another agent session's server.`
        : e.message;
    console.error(`[my-pwa-tools] ${problem}`);
  });
  server.on('connection', (page) => {
    pages.push(page);
    page.on('message', (raw) => {
      const reply = JSON.parse(String(raw)) as AgentReply;
      const w = waiting.get(reply.id);
      if (!w) return;
      waiting.delete(reply.id);
      if (reply.ok) w.resolve(reply.data);
      else w.reject(new Error(reply.error));
    });
    page.on('close', () => {
      pages.splice(pages.indexOf(page), 1);
      for (const [id, w] of waiting)
        if (w.page === page) {
          waiting.delete(id);
          w.reject(new Error('The page was closed or reloaded before it answered.'));
        }
    });
  });

  // With several tabs open, the most recently connected one is driven.
  const current = () => pages[pages.length - 1];

  return {
    connected: () => pages.length > 0,
    problem: () => problem,
    async waitForPage(timeoutMs) {
      const end = Date.now() + timeoutMs;
      while (!current() && !problem && Date.now() < end)
        await new Promise((r) => setTimeout(r, 200));
      return !!current();
    },
    request(command, args = {}, timeoutMs = 60_000) {
      const page = current();
      if (!page) return Promise.reject(new Error(problem ?? NOT_CONNECTED));
      const id = `c${++seq}`;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          waiting.delete(id);
          reject(new Error(`The page did not answer "${command}" in time.`));
        }, timeoutMs);
        waiting.set(id, {
          page,
          resolve: (v) => (clearTimeout(timer), resolve(v)),
          reject: (e) => (clearTimeout(timer), reject(e)),
        });
        page.send(JSON.stringify({ type: 'command', id, command, args } satisfies AgentCommand));
      });
    },
    close: () => {
      for (const p of pages) p.terminate();
      server.close();
    },
  };
}
