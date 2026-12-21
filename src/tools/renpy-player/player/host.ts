// Our own host page for the pinned runtime, loaded in an iframe via srcdoc (same origin). It has the
// stock DOM ids the runtime expects, redirects game/<remote path> requests to blob URLs, gives the
// game its own save database and reports everything to the shell with postMessage (HostMessage).
import { isUsableResponse } from '../../../shell/offline/probes';

export const RUNTIME_VERSION = '8.6.2';
export const RUNTIME_FILES = ['renpy.wasm', 'renpy.data', 'renpy.js', 'renpy-pre.js'];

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

const CSS = `html,body{margin:0;height:100%;background:#000;overflow:hidden;overscroll-behavior:none;font-family:sans-serif}
#canvas,#overlayDiv{position:absolute;inset:0;width:100%;height:100%;border:0 none}#canvas{background:#000}
.visible{visibility:visible;opacity:1;transition:opacity .1s linear}.hidden{visibility:hidden;opacity:0;transition:visibility 0s .25s,opacity .25s linear}
#statusDiv,#inputDiv{background:rgba(0,0,0,.75);width:50%;margin:auto;min-width:min(340px,100%);box-sizing:border-box;padding:10px;position:absolute;top:0;left:0;right:0;border-radius:0 0 5px 5px}
#statusTextDiv{overflow:auto;max-height:40vh;color:#ccc;font-size:14px}#statusProgress{display:none;width:100%}
#inputDiv{width:65%;padding-left:10px;padding-right:20px}#inputPrompt{color:#eee;font-size:150%;margin:1em 0}
#inputText{width:100%;box-sizing:border-box;font-size:175%;padding:5px;background:inherit;color:#eee}
#presplash{position:absolute;inset:0;display:block;margin:auto;width:100%;height:100%;background:#000}
#ContextContainer{display:none}`;

/** The browser-side script. Plain ES2017 source text, config injected as JSON. */
const SCRIPT = `(function(){
var C=window.__CFG,P=function(m){try{parent.postMessage(m,C.origin)}catch(e){}};
window.gameZipURL=C.gameZipUrl;
var base=new URL('.',document.baseURI).pathname+'game/';
function redirect(u){try{var p=new URL(String(u),document.baseURI);if(p.origin===C.origin&&p.pathname.indexOf(base)===0){
var rel=decodeURIComponent(p.pathname.slice(base.length));if(Object.prototype.hasOwnProperty.call(C.remote,rel))return C.remote[rel];}}catch(e){}return u;}
var xo=XMLHttpRequest.prototype.open;
XMLHttpRequest.prototype.open=function(m,u){var a=Array.prototype.slice.call(arguments);a[1]=redirect(u);return xo.apply(this,a);};
var fe=window.fetch;window.fetch=function(i,o){return fe.call(this,typeof i==='string'?redirect(i):i,o);};
var syncing=false;
function sync(){try{if(syncing||!window.FS||!FS.syncfs)return;syncing=true;FS.syncfs(false,function(){syncing=false;});}catch(e){syncing=false;}}
window.Module={locateFile:function(f){return C.runtime+f;},preRun:[function(){
 var getDB=IDBFS.getDB.bind(IDBFS);IDBFS.getDB=function(n,cb){return getDB('renpy-player-game-'+C.gameId+':'+n,cb);};
 var s=FS.syncfs;FS.syncfs=function(a,b){if(typeof a==='function'){b=a;a=false;}
  return s.call(FS,a,function(err){if(!a)P({type:'saved'});if(b)b(err);});};
}]};
window.addEventListener('error',function(e){var m=e&&e.message;if(!m||/ResizeObserver/.test(m))return;P({type:'error',message:String(m).slice(0,500)});});
window.addEventListener('unhandledrejection',function(e){var r=e&&e.reason;P({type:'error',message:String(r&&r.message||r).slice(0,500)});});
document.addEventListener('visibilitychange',function(){if(document.visibilityState==='hidden')sync();});
window.addEventListener('pagehide',sync);
window.addEventListener('message',function(e){if(e.source===parent&&e.data&&e.data.type==='sync')sync();});
setInterval(function(){P({type:'heartbeat'});},1000);
function load(src,cb){var s=document.createElement('script');s.src=C.runtime+src;s.onload=cb;
 s.onerror=function(){P({type:'error',message:'Could not load the game engine ('+src+').'});};document.body.appendChild(s);}
load('renpy-pre.js',function(){
 var pr=Module.print;Module.print=Module.printErr=function(t){try{P({type:'log',line:String(t)});}catch(e){}return pr&&pr.apply(this,arguments);};
 Module.onAbort=function(r){P({type:'abort',reason:String(r||'The game aborted unexpectedly.')});var c=document.getElementById('canvas');if(c)c.remove();};
 var pe=window.presplashEnd;window.presplashEnd=function(){P({type:'started'});return pe&&pe.apply(this,arguments);};
 window.atExit=function(){P({type:'abort',reason:'exit: the game closed itself.'});};
 document.getElementById('canvas').addEventListener('webglcontextlost',function(){P({type:'webglcontextlost'});});
 load('renpy.js');
});
P({type:'ready'});
})();`;

/** The full srcdoc for the game iframe. */
export function buildHostHtml(config: HostConfig): string {
  const json = JSON.stringify(config).replace(/</g, '\\u003c');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Game</title>
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><style>${CSS}</style></head><body>
<canvas id="canvas" oncontextmenu="event.preventDefault()" tabindex="-1"></canvas><div id="overlayDiv"></div><div id="presplash"></div>
<div id="ContextContainer"><a id="ContextButton"></a><div id="ContextMenu" style="display:none"></div></div>
<div id="statusDiv" class="hidden"><div id="statusTextDiv"></div><progress id="statusProgress" value="0" max="100"></progress></div>
<div id="inputDiv" class="hidden"><form id="inputForm"><div id="inputPrompt"></div><input id="inputText" type="text"></form></div>
<script>window.__CFG=${json};</script><script>${SCRIPT}</script></body></html>`;
}

export type RuntimeStatus = 'ok' | 'offline' | 'missing';

async function runtimeFullyCached(): Promise<boolean> {
  try {
    const cache = await caches.open(`renpy-runtime-${RUNTIME_VERSION}`);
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
