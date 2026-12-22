// Our own host page for the pinned runtime, loaded in an iframe via srcdoc (same origin). It has the
// stock DOM ids the runtime expects, redirects game/<remote path> requests to blob URLs, gives the
// game its own save database and reports everything to the shell with postMessage (HostMessage).
import { isUsableResponse } from '../../../shell/offline/probes';
import { RUNTIME_CACHE_NAME, RUNTIME_FILES, RUNTIME_VERSION } from '../runtime';
import HOST_CSS from './host-page.css?raw';
import HOST_SCRIPT from './host-page.js?raw';

export const runtimeBase = (): string => `${import.meta.env.BASE_URL}renpy/${RUNTIME_VERSION}/`;
export const runtimeUrls = (): string[] =>
  RUNTIME_FILES.map((f) => new URL(runtimeBase() + f, location.href).href);

export interface HostConfig {
  gameId: string;
  /** Blob URL of the stored game.zip. */
  gameZipUrl: string;
  /** game/<path> (decoded) to blob URL. */
  remote: Record<string, string>;
  /** Absolute URL of the runtime folder, trailing slash. */
  runtime: string;
  /** The shell's origin: an about:srcdoc page reports `null` as its own, so it is passed in. */
  origin: string;
}

/** The full srcdoc for the game iframe. */
export function buildHostHtml(config: HostConfig): string {
  const json = JSON.stringify(config).replace(/</g, '\\u003c');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Game</title>
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><style>${HOST_CSS.trim()}</style></head><body>
<canvas id="canvas" oncontextmenu="event.preventDefault()" tabindex="-1"></canvas><div id="overlayDiv"></div><div id="presplash"></div>
<div id="ContextContainer"><a id="ContextButton"></a><div id="ContextMenu" style="display:none"></div></div>
<div id="statusDiv" class="hidden"><div id="statusTextDiv"></div><progress id="statusProgress" value="0" max="100"></progress></div>
<div id="inputDiv" class="hidden"><form id="inputForm"><div id="inputPrompt"></div><input id="inputText" type="text"></form></div>
<script>window.__CFG=${json};</script><script>${HOST_SCRIPT.trim()}</script></body></html>`;
}

const VIDEO_TYPES: Record<string, string> = {
  webm: 'video/webm',
  mkv: 'video/webm',
  mp4: 'video/mp4',
  ogv: 'video/ogg',
};

/** Stored files have no media type; <video> needs one (no bytes are copied). */
export function withVideoType(path: string, blob: Blob): Blob {
  const type = VIDEO_TYPES[path.split('.').pop()!.toLowerCase()];
  return type ? blob.slice(0, blob.size, type) : blob;
}

export type RuntimeStatus = 'ok' | 'offline' | 'missing';

async function runtimeFullyCached(): Promise<boolean> {
  try {
    const cache = await caches.open(RUNTIME_CACHE_NAME);
    for (const url of runtimeUrls()) {
      const res = await cache.match(url);
      if (!res || !isUsableResponse(res)) return false;
    }
    return true;
  } catch {
    return false;
  }
}

/** Checks the pinned runtime is reachable: cached or online; a 404 or an HTML fallback is "missing". */
export async function checkRuntime(): Promise<RuntimeStatus> {
  try {
    const res = await fetch(new URL(runtimeBase() + 'renpy-pre.js', location.href).href);
    void res.body?.cancel().catch(() => undefined);
    const type = res.headers.get('content-type') ?? '';
    if (!res.ok || type.includes('text/html')) return 'missing';
    // Offline, renpy-pre.js alone may come from a partial cache: every engine file must be there.
    if (!navigator.onLine && !(await runtimeFullyCached())) return 'offline';
    return 'ok';
  } catch {
    return 'offline';
  }
}
