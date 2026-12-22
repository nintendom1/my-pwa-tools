/* Browser script for the game iframe (ES2017, no modules). Imported as raw text by host.ts and
   inlined into the srcdoc; window.__CFG is injected before it runs. */
/* global window, document, parent, setInterval, XMLHttpRequest, IDBFS, FS, Module, URL */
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
    load('renpy.js');
  });
  P({ type: 'ready' });
})();
