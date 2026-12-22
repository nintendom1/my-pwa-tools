import { beforeEach, describe, expect, it, vi } from 'vitest';
import { immersive, setImmersive } from '../../../shell/immersive';
import type { Pane } from '../../../shell/panes';
import { readRotateHintDismissed, ROTATE_HINT_KEY, writeRotateHintDismissed } from './persist';
import { parseProgress, sendEscape } from './stageView';

describe('host progress message', () => {
  it('keeps text and clamps the fraction', () => {
    expect(parseProgress({ type: 'progress', text: 'Loading', value: 0.4 })).toEqual({
      text: 'Loading',
      value: 0.4,
    });
    expect(parseProgress({ type: 'progress', text: 'x', value: 7 })?.value).toBe(1);
    expect(parseProgress({ type: 'progress', text: 'x' })).toEqual({ text: 'x' });
    expect(parseProgress({ type: 'started' })).toBeNull();
  });
});

describe('Escape bridge', () => {
  it('posts the key message to the game frame', () => {
    const postMessage = vi.fn();
    expect(sendEscape({ contentWindow: { postMessage } }, 'https://x')).toBe(true);
    expect(postMessage).toHaveBeenCalledWith({ type: 'key', key: 'Escape' }, 'https://x');
    expect(sendEscape({ contentWindow: null }, 'https://x')).toBe(false);
  });
});

describe('immersive signal', () => {
  it('sets and clears', () => {
    const [a, b] = [{} as Pane, {} as Pane];
    setImmersive(true, a);
    expect(immersive.value).toBe(a);
    setImmersive(false, b); // the other side closing its tool changes nothing
    expect(immersive.value).toBe(a);
    setImmersive(false, a);
    expect(immersive.value).toBeNull();
  });
});

describe('rotate hint', () => {
  beforeEach(() => {
    const m = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void m.set(k, v),
      removeItem: (k: string) => void m.delete(k),
    });
  });
  it('remembers dismissal', () => {
    expect(readRotateHintDismissed()).toBe(false);
    writeRotateHintDismissed();
    expect(localStorage.getItem(ROTATE_HINT_KEY)).toBe('1');
    expect(readRotateHintDismissed()).toBe(true);
  });
});
