import { describe, expect, it } from 'vitest';
import { confirmLeave, isGuarded, leaveRequest, setLeaveGuard } from '../../shell/leaveGuard';
import { classifyArchive, parseRemoteFiles, planImport, PINNED_VERSION } from './import/detect';
import { runQueue } from './import/queue';
import { isSafePath, readEntryText, readZipEntries, ZipError } from './import/zip';
import {
  appendLog,
  beginSession,
  isFrozen,
  parseMarker,
  recordCrash,
  startupPrompt,
  withPhase,
} from './session';
import { removeSummary } from './store';

// A tiny ZIP writer (stored entries only) so the tests need no files or WebAssembly.
function zip(files: [string, string][], opts: { truncate?: number; rawSize?: number } = {}): Blob {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const [name, text] of files) {
    const n = enc.encode(name);
    const d = enc.encode(text);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint32(18, d.length, true);
    local.setUint32(22, d.length, true);
    local.setUint16(26, n.length, true);
    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true);
    if (opts.rawSize) cen.setUint16(10, 8, true);
    cen.setUint32(20, d.length, true);
    cen.setUint32(24, opts.rawSize ?? d.length, true);
    cen.setUint16(28, n.length, true);
    cen.setUint32(42, offset, true);
    parts.push(new Uint8Array(local.buffer), n, d);
    central.push(new Uint8Array(cen.buffer), n);
    offset += 30 + n.length + d.length;
  }
  const cdSize = central.reduce((a, c) => a + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true);
  end.setUint32(16, offset, true);
  const blob = new Blob([...parts, ...central, new Uint8Array(end.buffer)] as BlobPart[]);
  return opts.truncate ? blob.slice(0, blob.size - opts.truncate) : blob;
}

const code = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return e instanceof ZipError ? e.code : 'other';
  }
  return 'none';
};

describe('zip validation', () => {
  it('reads names and content of a valid archive', async () => {
    const z = zip([
      ['game/script_version.txt', '(8, 6, 2)'],
      ['main.py', 'x'],
    ]);
    const entries = await readZipEntries(z);
    expect(entries.map((e) => e.name)).toEqual(['game/script_version.txt', 'main.py']);
    expect(await readEntryText(z, entries[0]!)).toBe('(8, 6, 2)');
  });

  it('rejects traversal, absolute, backslash and drive paths', async () => {
    for (const bad of ['../evil', 'a/../../evil', '/etc/passwd', 'a\\b', 'C:/x', 'a//b']) {
      expect(isSafePath(bad)).toBe(false);
      expect(await code(readZipEntries(zip([[bad, 'x']])))).toBe('unsafe-path');
    }
    expect(isSafePath('game/images/bg club.jpg')).toBe(true);
  });

  it('rejects duplicate entries', async () => {
    expect(
      await code(
        readZipEntries(
          zip([
            ['a.txt', '1'],
            ['a.txt', '2'],
          ]),
        ),
      ),
    ).toBe('duplicate-entry');
  });

  it('rejects non-zip, truncated, too many entries and excessive expansion', async () => {
    expect(await code(readZipEntries(new Blob(['hello world, definitely not a zip file'])))).toBe(
      'not-a-zip',
    );
    expect(await code(readZipEntries(zip([['a', 'x']], { truncate: 10 })))).toBe('not-a-zip');
    const many = zip([
      ['a', '1'],
      ['b', '2'],
      ['c', '3'],
    ]);
    expect(
      await code(
        readZipEntries(many, {
          maxEntries: 2,
          maxTotalBytes: 1e9,
          maxRatio: 1000,
          maxCentralDirBytes: 1e6,
        }),
      ),
    ).toBe('too-many-entries');
    expect(await code(readZipEntries(zip([['a', 'x']], { rawSize: 3e9 })))).toBe(
      'too-large-expansion',
    );
  });
});

const web = [
  'index.html',
  'renpy.js',
  'renpy-pre.js',
  'renpy.wasm',
  'game.zip',
  'game/',
  'game/a.png',
];
const inner = ['main.py', 'renpy/main.pyc', 'game/script.rpyc', 'game/script_version.txt'];

describe('format detection', () => {
  it('classifies web export, bare archive, desktop distribution and unknown', () => {
    expect(classifyArchive(web).kind).toBe('web-export');
    expect(classifyArchive(web.map((n) => `export/${n}`))).toEqual({
      kind: 'web-export',
      prefix: 'export/',
    });
    expect(classifyArchive(inner).kind).toBe('bare');
    expect(classifyArchive(['renpy/a.pyc', 'game/s.rpyc', 'lib/x', 'MyGame.sh']).kind).toBe(
      'desktop',
    );
    expect(classifyArchive(['photos/a.jpg', 'notes.txt']).kind).toBe('unknown');
  });

  const base = {
    outerNames: web,
    innerNames: inner,
    scriptVersion: '(8, 6, 2)',
    remoteList: 'a.png\nimage 1,1\n',
  };

  it('plans a web export taking only game.zip and the listed game files', () => {
    const plan = planImport(base);
    expect(plan).toMatchObject({ ok: true, kind: 'web-export', gameZipEntry: 'game.zip' });
    expect(plan.ok && plan.remote).toEqual([{ path: 'a.png', entry: 'game/a.png' }]);
  });

  it('refuses a desktop distribution, a wrong version and missing remote files', () => {
    expect(
      planImport({ ...base, outerNames: ['renpy/a', 'game/b', 'x.sh'], innerNames: [] }),
    ).toMatchObject({ ok: false, code: 'desktop-distribution' });
    expect(PINNED_VERSION).toBe('8.6.2');
    expect(planImport({ ...base, remoteList: 'gone.png\nimage 1,1\n' })).toMatchObject({
      ok: false,
      code: 'missing-remote-files',
    });
    expect(
      planImport({ ...base, outerNames: inner, innerNames: inner, remoteList: '' }),
    ).toMatchObject({
      ok: true,
      kind: 'inzip',
    });
  });

  it('handles the version matrix: same, other 8.x, 7.x and unreadable', () => {
    expect(planImport(base)).toMatchObject({ ok: true });
    expect(planImport(base)).not.toHaveProperty('versionWarning', '8.6.2');
    expect(planImport({ ...base, scriptVersion: '(8, 5, 1)' })).toMatchObject({
      ok: false,
      code: 'version-mismatch',
      detectedVersion: '8.5.1',
    });
    expect(
      planImport({ ...base, scriptVersion: '(8, 5, 1)' }, { allowVersion: '8.4.0' }),
    ).toMatchObject({
      ok: false,
      code: 'version-mismatch',
    });
    expect(
      planImport({ ...base, scriptVersion: '(8, 5, 1)' }, { allowVersion: '8.5.1' }),
    ).toMatchObject({
      ok: true,
      versionWarning: '8.5.1',
    });
    for (const scriptVersion of ['(7, 5, 0)', 'garbage', null])
      expect(planImport({ ...base, scriptVersion }, { allowVersion: '7.5.0' })).toMatchObject({
        ok: false,
        code: 'unsupported-version',
      });
  });

  it('refuses remote paths that leave game/', () => {
    expect(parseRemoteFiles('../../secret\nimage 1,1\n')).toEqual({ unsafe: '../../secret' });
    expect(planImport({ ...base, remoteList: '../x\nimage 1,1\n' })).toMatchObject({
      ok: false,
      code: 'unsafe-path',
    });
  });
});

describe('session state machine', () => {
  it('shows nothing without a marker and never offers to launch by itself', () => {
    expect(startupPrompt(null)).toEqual({ kind: 'none' });
    expect(startupPrompt(parseMarker('{not json'))).toEqual({ kind: 'none' });
  });

  it('turns a leftover marker into a closed-unexpectedly prompt; two in a row mean too large', () => {
    const first = startupPrompt({ gameId: 'g', phase: 'running', crashes: 0 });
    expect(first).toMatchObject({
      kind: 'closed-unexpectedly',
      crashes: 1,
      probablyTooLarge: false,
    });
    const second = startupPrompt({ gameId: 'g', phase: 'launching', crashes: 1 });
    expect(second).toMatchObject({ crashes: 2, probablyTooLarge: true });
    expect(startupPrompt({ gameId: '', phase: 'importing', crashes: 0 })).toEqual({
      kind: 'import-interrupted',
    });
  });

  it('carries crashes for the same game only, and a marker round-trips', () => {
    const m = recordCrash(beginSession(null, 'g', 'launching'));
    expect(beginSession(m, 'g', 'launching').crashes).toBe(1);
    expect(beginSession(m, 'other', 'launching').crashes).toBe(0);
    expect(parseMarker(JSON.stringify(withPhase(m, 'running')))).toEqual({
      gameId: 'g',
      phase: 'running',
      crashes: 1,
    });
    expect(parseMarker('{"gameId":"g","phase":"nope","crashes":0}')).toBeNull();
  });

  it('flags a freeze only while visible, and keeps the newest log lines', () => {
    expect(isFrozen(20000, 1000, true)).toBe(true);
    expect(isFrozen(20000, 1000, false)).toBe(false);
    expect(isFrozen(3000, 1000, true)).toBe(false);
    expect(['a', 'b', 'c'].reduce((l, x) => appendLog(l, x, 2), [] as string[])).toEqual([
      'b',
      'c',
    ]);
  });
});

describe('leave guard', () => {
  it('lets everything through without a guard', async () => {
    setLeaveGuard(false);
    expect(await confirmLeave()).toBe(true);
  });

  it('stay resolves false and keeps the guard; leave runs beforeLeave and resolves true but keeps the guard until the tool goes away', async () => {
    let synced = 0;
    setLeaveGuard({ beforeLeave: () => void synced++ });
    const stay = confirmLeave();
    leaveRequest.value?.resolve(false);
    expect(await stay).toBe(false);
    expect(isGuarded()).toBe(true);
    expect(synced).toBe(0);
    const leave = confirmLeave();
    leaveRequest.value?.resolve(true);
    expect(await leave).toBe(true);
    expect(synced).toBe(1);
    expect(isGuarded()).toBe(true); // a cancelled navigation must leave the game protected
    setLeaveGuard(false);
  });

  it('stays single-flight while beforeLeave is still saving', async () => {
    let finish = () => {};
    setLeaveGuard({ beforeLeave: () => new Promise<void>((r) => (finish = r)) });
    const first = confirmLeave();
    leaveRequest.value?.resolve(true);
    expect(await confirmLeave()).toBe(false); // e.g. Back pressed during the save
    finish();
    expect(await first).toBe(true);
    setLeaveGuard(false);
  });

  it('never stacks: a second request while one is open resolves false', async () => {
    setLeaveGuard(true);
    const first = confirmLeave();
    expect(await confirmLeave()).toBe(false);
    leaveRequest.value?.resolve(false);
    expect(await first).toBe(false);
    setLeaveGuard(false);
  });
});

describe('removeSummary', () => {
  it('words each outcome honestly', () => {
    expect(removeSummary('Q', { files: true, saves: null })).toEqual({
      ok: true,
      text: 'Removed Q.',
    });
    expect(removeSummary('Q', { files: true, saves: true }).text).toBe('Removed Q and its saves.');
    const blocked = removeSummary('Q', { files: false, saves: false });
    expect(blocked.ok).toBe(false);
    expect(blocked.text).toContain('Nothing was removed');
    const kept = removeSummary('Q', { files: false, saves: null });
    expect(kept.ok).toBe(false);
    expect(kept.text).toContain('kept');
  });
});

describe('import queue', () => {
  it('runs in order, records each result and continues after a failure', async () => {
    const order: string[] = [];
    const game = { id: 'x' } as never;
    const lines = await runQueue(['a', 'b', 'c', 'd'], {
      nameOf: (f) => f,
      wasThere: (r) => (r.game as { id: string }).id === 'old',
      run: async (f) => {
        order.push(f);
        if (f === 'b') return { ok: false, code: 'not-a-zip', message: 'Bad zip.' };
        if (f === 'c') throw new Error('boom');
        if (f === 'd') return null;
        return { ok: true, game };
      },
    });
    expect(order).toEqual(['a', 'b', 'c', 'd']);
    expect(lines.map((l) => l.status)).toEqual(['imported', 'failed', 'failed', 'skipped']);
    expect(lines[1]!.message).toBe('Bad zip.');
  });
});
