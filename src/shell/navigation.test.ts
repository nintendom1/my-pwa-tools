import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bindHistory } from './history';
import { createNavigator } from './navigation';

/** Loads that only finish when the test says so. */
function setup() {
  const loads: { id: string; ok: () => void; fail: () => void; signal: AbortSignal }[] = [];
  const nav = createNavigator<string>({
    delayMs: () => 120,
    load: (id, { signal }) =>
      new Promise((resolve, reject) => {
        loads.push({
          id,
          signal,
          ok: () => resolve(`module ${id}`),
          fail: () => reject(new Error('offline')),
        });
      }),
  });
  const state = () => nav.state.value;
  const finish = async (n: number, how: 'ok' | 'fail' = 'ok') => {
    loads[n]![how]();
    await vi.advanceTimersByTimeAsync(0);
  };
  return { nav, loads, state, finish };
}

/** setup() with workspace "a" already showing. */
async function onA() {
  const t = setup();
  t.nav.request('a');
  await t.finish(0);
  return t;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('navigator', () => {
  it('shows nothing for a load that beats the delay', async () => {
    const { nav, state, finish } = await onA();
    nav.request('b');
    vi.advanceTimersByTime(119);
    expect(state().status).toBe('pending');
    await finish(1);
    expect(state()).toMatchObject({ status: 'idle', current: { id: 'b' } });
  });

  it('keeps the old workspace while a slow one loads, then resolves', async () => {
    const { nav, state, finish } = await onA();
    nav.request('b');
    vi.advanceTimersByTime(120);
    expect(state()).toMatchObject({ status: 'loading', current: { id: 'a' }, target: 'b' });
    await finish(1);
    expect(state()).toMatchObject({ status: 'resolving', current: { id: 'b' } });
    nav.settle();
    expect(state().status).toBe('idle');
  });

  it('commits a cached workspace immediately', async () => {
    const { nav, loads, state, finish } = await onA();
    nav.request('b');
    await finish(1);
    nav.request('a');
    expect(state()).toMatchObject({ status: 'idle', current: { id: 'a' } });
    expect(loads).toHaveLength(2);
  });

  it('never activates a cancelled load, but keeps it for next time', async () => {
    const { nav, loads, state, finish } = await onA();
    nav.request('b');
    vi.advanceTimersByTime(120);
    expect(nav.cancel()).toBe(true);
    expect(loads[1]!.signal.aborted).toBe(true);
    await finish(1);
    expect(state()).toMatchObject({ status: 'canceled', current: { id: 'a' } });
    nav.settle();
    nav.request('b');
    expect(state().current!.id).toBe('b');
  });

  it('lets only the newest request win', async () => {
    const { nav, state, finish } = await onA();
    nav.request('b');
    nav.request('c');
    await finish(1); // b arrives late
    expect(state()).toMatchObject({ current: { id: 'a' }, target: 'c' });
    await finish(2);
    expect(state().current!.id).toBe('c');
    vi.advanceTimersByTime(500);
    expect(state().status).toBe('idle');
  });

  it('retries as a new request and counts repeated failures', async () => {
    const { nav, state, finish } = await onA();
    nav.request('b');
    await finish(1, 'fail');
    expect(state()).toMatchObject({ status: 'error', failures: 1, current: { id: 'a' } });
    const first = state().requestId;
    nav.retry();
    expect(state().requestId).toBeGreaterThan(first);
    expect(state().status).toBe('loading');
    await finish(2, 'fail');
    expect(state()).toMatchObject({ status: 'error', failures: 2 });
  });
});

describe('history', () => {
  async function browser(first = '#/tools/a', ids = ['a', 'b', 'c']) {
    const t = setup();
    const entries = [first];
    let index = 0;
    let changed = () => {};
    const routing = bindHistory(
      () => t.nav,
      {
        hash: () => entries[index]!,
        push: (h) => {
          entries.splice(++index, Infinity, h);
          changed();
        },
        replace: (h) => (entries[index] = h),
        back: () => {
          index--;
          changed();
        },
        onChange: (fn) => (changed = fn),
      },
      () => ids,
    );
    routing.start();
    await t.finish(0);
    const where = () => entries.slice(0, index + 1);
    const pressBack = () => {
      index--;
      changed();
    };
    /** A link, or a card opening: the address changes without going through the router. */
    const visit = (hash: string) => {
      entries.splice(++index, Infinity, hash);
      changed();
    };
    return { ...t, routing, where, pressBack, visit };
  }

  it('cancels on Back without leaving the app', async () => {
    const { routing, state, where, pressBack } = await browser();
    routing.navigate('b');
    pressBack();
    expect(state()).toMatchObject({ status: 'idle', current: { id: 'a' } });
    expect(where()).toEqual(['#/tools/a']);
  });

  it('uses one entry however many times a pending load is superseded', async () => {
    const { routing, state, where } = await browser();
    routing.navigate('b');
    routing.navigate('c');
    expect(where()).toEqual(['#/tools/a', '#/tools/c']);
    routing.cancel();
    expect(where()).toEqual(['#/tools/a']);
    expect(state().current!.id).toBe('a');
  });

  it('keeps a board open while its cards open and close', async () => {
    const { loads, state, visit, pressBack } = await browser('#/boards/x1', ['a', 'board:x1']);
    expect(state().current!.id).toBe('board:x1');
    visit('#/boards/x1/card-1');
    pressBack();
    expect(state()).toMatchObject({ status: 'idle', current: { id: 'board:x1' } });
    expect(loads).toHaveLength(1);
  });

  it('leaves a board that is gone, and can open it again once it is back', async () => {
    const ids = ['a', 'board:x1'];
    const { routing, state, where, finish } = await browser('#/boards/x1/card-1', ids);
    ids.pop();
    routing.recheck();
    await finish(1);
    expect(state().current!.id).toBe('a');
    expect(where()).toEqual(['#/tools/a']);
    ids.push('board:x1');
    routing.navigate('board:x1');
    expect(state().current!.id).toBe('board:x1');
  });
});
