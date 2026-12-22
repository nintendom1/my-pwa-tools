/* Browser script for the game iframe (ES2017, no modules). Imported as raw text by host.ts and
   inlined into the srcdoc; window.__CFG is injected before it runs. */
/* global window, document, parent, setInterval, XMLHttpRequest, IDBFS, FS, Module, URL, MutationObserver, KeyboardEvent, AudioContext, HEAPU8 */
(function () {
  var C = window.__CFG,
    P = function (m) {
      try {
        parent.postMessage(m, C.origin);
      } catch (e) {
        void e; // ignored on purpose
      }
    };
  function log(line) {
    P({ type: 'log', line: line });
  }
  function mb(bytes) {
    return Math.round(bytes / 1048576) + ' MB';
  }
  // The engine's file errors carry only a number and print as "[object Object]".
  var ERRNO = {
    2: 'no permission',
    44: 'no such file or folder',
    48: 'out of memory',
    51: 'disk full',
  };
  function describe(e, fallback) {
    if (!e || typeof e !== 'object') return String(e || fallback || 'Unknown error');
    if (typeof e.errno === 'number')
      return 'File error ' + e.errno + (ERRNO[e.errno] ? ' (' + ERRNO[e.errno] + ')' : '');
    return (
      (e.name && e.name !== 'Error' ? e.name + ': ' : '') + (e.message || fallback || String(e))
    );
  }
  function logStack(e) {
    if (e && e.stack)
      String(e.stack)
        .split('\n')
        .slice(0, 12)
        .forEach(function (l) {
          if (l.trim()) log('    ' + l.trim().slice(0, 200));
        });
  }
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
    if (a[1] !== u) {
      var name = String(u).replace(/^.*?game\//, '');
      this.addEventListener('loadend', function () {
        var n = this.response && this.response.byteLength;
        log(
          n ? '[file] ' + name + ' ' + mb(n) : '[file] FAILED ' + name + ' status ' + this.status,
        );
      });
    }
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
    log('[error] at ' + String(e.filename || '?').slice(-80) + ':' + e.lineno + ':' + e.colno);
    logStack(e.error);
    P({ type: 'error', message: describe(e.error, m).slice(0, 500) });
  });
  window.addEventListener('unhandledrejection', function (e) {
    var r = e && e.reason;
    log('[error] unhandled promise rejection');
    logStack(r);
    P({ type: 'error', message: describe(r).slice(0, 500) });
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
  // The engine reports sound and video trouble only on the console.
  ['warn', 'error'].forEach(function (level) {
    var original = console[level];
    console[level] = function () {
      log('[' + level + '] ' + Array.prototype.map.call(arguments, String).join(' '));
      return original.apply(console, arguments);
    };
  });
  // Decoded sound is far larger than the file and counts against the page's memory.
  if (window.AudioContext) {
    var decode = AudioContext.prototype.decodeAudioData;
    AudioContext.prototype.decodeAudioData = function (data, ok, bad) {
      return decode.call(
        this,
        data,
        function (b) {
          log(
            '[audio] ' + Math.round(b.duration) + ' s = ' + mb(b.length * b.numberOfChannels * 4),
          );
          if (ok) ok(b);
        },
        bad,
      );
    };
  }
  // Where the script is and how much memory is in use, so a page killed without an error still
  // leaves a trail. The query runs in a scope of its own: it adds nothing to the game or its saves.
  var QUERY =
    "import sys; R = sys.modules['renpy']; c = R.display.im.cache; " +
    'result = list(R.exports.get_filename_line()) + [c.get_total_size() * 4, c.cache_limit * 4]';
  var asking = false,
    lastState = '',
    lastStateAt = 0;
  function reportState() {
    if (asking || typeof window.renpy_exec !== 'function') return;
    asking = true;
    window
      .renpy_exec(QUERY)
      .then(
        function (r) {
          return r[0] + ':' + r[1] + ', images ' + mb(r[2]) + ' of ' + mb(r[3]);
        },
        function (e) {
          return 'position unknown (' + describe(e) + ')';
        },
      )
      .then(function (s) {
        asking = false;
        var heap = typeof HEAPU8 === 'undefined' ? '' : ', engine ' + mb(HEAPU8.length);
        s += heap;
        if (s === lastState && Date.now() - lastStateAt < 60000) return;
        lastState = s;
        lastStateAt = Date.now();
        log('[state] ' + s);
      });
  }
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
      setInterval(reportState, 5000);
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
