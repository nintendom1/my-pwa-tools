/* Browser script for the game iframe (ES2017, no modules). Imported as raw text by host.ts and
   inlined into the srcdoc; window.__CFG is injected before it runs. */
/* global window, document, parent, setInterval, XMLHttpRequest, IDBFS, FS, Module, URL, MutationObserver, KeyboardEvent */
(function () {
  var C = window.__CFG,
    P = function (m) {
      try {
        parent.postMessage(m, C.origin);
      } catch (e) {
        void e; // ignored on purpose
      }
    };
  window.gameZipURL = C.gameZipUrl;
  var base = new URL('.', document.baseURI).pathname + 'game/';
  function redirect(u) {
    try {
      var p = new URL(String(u), document.baseURI);
      if (p.origin === C.origin && p.pathname.indexOf(base) === 0) {
        var rel = decodeURIComponent(p.pathname.slice(base.length));
        if (Object.prototype.hasOwnProperty.call(C.remote, rel)) return C.remote[rel];
      }
    } catch (e) {
      void e; // ignored on purpose
    }
    return u;
  }
  var xo = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (m, u) {
    var a = Array.prototype.slice.call(arguments);
    a[1] = redirect(u);
    return xo.apply(this, a);
  };
  var fe = window.fetch;
  window.fetch = function (i, o) {
    return fe.call(this, typeof i === 'string' ? redirect(i) : i, o);
  };
  // Videos do not go through XHR: the engine builds `new URL('./game/x.webm', window.location)`, and
  // this page's location is about:srcdoc, which cannot be a base. Resolve against the real base and
  // hand out the stored file instead.
  window.URL = new Proxy(window.URL, {
    construct: function (Target, args) {
      if (args.length > 1 && /^about:/.test(String(args[1])))
        args = [redirect(args[0]), document.baseURI];
      return Reflect.construct(Target, args);
    },
  });
  // Safari starts a video by itself only if the element was prepared during a tap (videoUnlock.ts).
  // The first ones come from the app page and must stay there; later taps in the game add more,
  // because the engine throws its video elements away when a movie ends.
  var shellVideos = [];
  try {
    shellVideos = parent.__renpyVideos || [];
  } catch (e) {
    void e; // ignored on purpose
  }
  var ownVideos = [];
  var createElement = document.createElement;
  document.createElement = function (name) {
    if (String(name).toLowerCase() === 'video') {
      var v = ownVideos.shift() || shellVideos.shift();
      if (v) return v;
    }
    return createElement.apply(document, arguments);
  };
  function topUpVideos(e) {
    if (!e.isTrusted) return;
    while (ownVideos.length < 4) {
      var v = createElement.call(document, 'video');
      v.playsInline = true;
      v.load();
      ownVideos.push(v);
    }
  }
  ['mouseup', 'touchend', 'click', 'keydown'].forEach(function (type) {
    window.addEventListener(type, topUpVideos, { capture: true, passive: true });
  });
  var append = document.body.appendChild;
  document.body.appendChild = function (node) {
    // Already in the app page: moving it here would lock it again.
    if (node && node.ownerDocument !== document && node.isConnected) return node;
    return append.call(this, node);
  };
  var syncing = false;
  function sync() {
    try {
      if (syncing || !window.FS || !FS.syncfs) return;
      syncing = true;
      FS.syncfs(false, function () {
        syncing = false;
      });
    } catch (e) {
      void e;
      syncing = false;
    }
  }
  window.Module = {
    locateFile: function (f) {
      return C.runtime + f;
    },
    preRun: [
      function () {
        var getDB = IDBFS.getDB.bind(IDBFS);
        IDBFS.getDB = function (n, cb) {
          return getDB('renpy-player-game-' + C.gameId + ':' + n, cb);
        };
        var s = FS.syncfs;
        FS.syncfs = function (a, b) {
          if (typeof a === 'function') {
            b = a;
            a = false;
          }
          return s.call(FS, a, function (err) {
            if (!a) P({ type: 'saved' });
            if (b) b(err);
          });
        };
      },
    ],
  };
  window.addEventListener('error', function (e) {
    var m = e && e.message;
    if (!m || /ResizeObserver/.test(m)) return;
    P({ type: 'error', message: String(m).slice(0, 500) });
  });
  window.addEventListener('unhandledrejection', function (e) {
    var r = e && e.reason;
    P({ type: 'error', message: String((r && r.message) || r).slice(0, 500) });
  });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') sync();
  });
  window.addEventListener('pagehide', sync);
  window.addEventListener('message', function (e) {
    if (e.source === parent && e.data && e.data.type === 'sync') sync();
  });
  setInterval(function () {
    P({ type: 'heartbeat' });
  }, 1000);
  // Real engine progress for the loading screen: the runtime writes its status into these nodes.
  var lastProg = '';
  function reportProgress() {
    var t = document.getElementById('statusTextDiv'),
      b = document.getElementById('statusProgress');
    var text = t ? String(t.textContent || '') : '';
    var v;
    if (b && b.max > 0 && b.value > 0) v = b.value / b.max;
    var key = text + '|' + v;
    if (key === lastProg) return;
    lastProg = key;
    P({ type: 'progress', value: v, text: text });
  }
  function watchProgress() {
    var t = document.getElementById('statusTextDiv'),
      b = document.getElementById('statusProgress');
    if (!t || !b || !window.MutationObserver) return;
    var o = new MutationObserver(reportProgress);
    o.observe(t, { childList: true, characterData: true, subtree: true });
    o.observe(b, { attributes: true });
    reportProgress();
  }
  // The shell's touch menu button asks for Escape; Ren'Py opens its game menu on it.
  function pressEscape() {
    var c = document.getElementById('canvas');
    var targets = [c, document];
    for (var i = 0; i < targets.length; i++) {
      var t = targets[i];
      if (!t) continue;
      ['keydown', 'keyup'].forEach(function (type) {
        var ev = new KeyboardEvent(type, {
          key: 'Escape',
          code: 'Escape',
          keyCode: 27,
          which: 27,
          bubbles: true,
          cancelable: true,
        });
        t.dispatchEvent(ev);
      });
      if (c) break; // events on the canvas bubble to the document
    }
  }
  window.addEventListener('message', function (e) {
    if (e.source === parent && e.data && e.data.type === 'key' && e.data.key === 'Escape')
      pressEscape();
  });
  function load(src, cb) {
    var s = document.createElement('script');
    s.src = C.runtime + src;
    s.onload = cb;
    s.onerror = function () {
      P({ type: 'error', message: 'Could not load the game engine (' + src + ').' });
    };
    document.body.appendChild(s);
  }
  load('renpy-pre.js', function () {
    var pr = Module.print;
    Module.print = Module.printErr = function (t) {
      try {
        P({ type: 'log', line: String(t) });
      } catch (e) {
        void e; // ignored on purpose
      }
      return pr && pr.apply(this, arguments);
    };
    Module.onAbort = function (r) {
      P({ type: 'abort', reason: String(r || 'The game aborted unexpectedly.') });
      var c = document.getElementById('canvas');
      if (c) c.remove();
    };
    var pe = window.presplashEnd;
    window.presplashEnd = function () {
      P({ type: 'started' });
      return pe && pe.apply(this, arguments);
    };
    window.atExit = function () {
      P({ type: 'abort', reason: 'exit: the game closed itself.' });
    };
    document.getElementById('canvas').addEventListener('webglcontextlost', function () {
      P({ type: 'webglcontextlost' });
    });
    watchProgress();
    load('renpy.js');
  });
  P({ type: 'ready' });
})();
