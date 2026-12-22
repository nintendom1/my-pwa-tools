import { describe, expect, it } from 'vitest';
import { withVideoType } from './host';
import HOST_SCRIPT from './host-page.js?raw';

describe('game videos', () => {
  it('gives stored videos a media type and leaves other files alone', async () => {
    const raw = new Blob(['data']);
    expect(withVideoType('movies/OP.WEBM', raw).type).toBe('video/webm');
    expect(await withVideoType('a.mp4', raw).text()).toBe('data');
    expect(withVideoType('images/bg.png', raw)).toBe(raw);
  });

  it('resolves the engine video URL, whose base is about:srcdoc, to the stored file', () => {
    // Runs only the redirect part of the page script, with a stand-in page.
    const cut = (from: string, to: string) => {
      const a = HOST_SCRIPT.indexOf(from);
      const b = HOST_SCRIPT.indexOf(to, a);
      expect(a).toBeGreaterThan(-1);
      expect(b).toBeGreaterThan(a);
      return HOST_SCRIPT.slice(a, b);
    };
    const part =
      cut('var base =', 'var xo =') + cut('window.URL = new Proxy', '// Safari starts a video');
    const win: { URL: typeof URL } = { URL };
    const config = {
      origin: 'https://example.test',
      remote: { 'gui/my title.webm': 'blob:https://example.test/1' },
    };
    new Function('window', 'document', 'C', part)(
      win,
      { baseURI: 'https://example.test/app/' },
      config,
    );
    expect(new win.URL('./game/gui/my title.webm', 'about:srcdoc').href).toBe(
      'blob:https://example.test/1',
    );
    expect(new win.URL('b', 'https://other.test/a/').href).toBe('https://other.test/a/b');
  });
});
