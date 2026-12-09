import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs script without types
import { privatePatterns, violation } from '../scripts/check-identity.mjs';

describe('identity check', () => {
  it('rejects personal-mail addresses', () => {
    expect(violation('Someone', `someone@${'gmail'}.com`)).toMatch(/personal-mail/);
    expect(violation('Someone', `someone@${'iCloud'}.com`)).toMatch(/personal-mail/);
  });

  it('allows noreply addresses and bots, old and new format', () => {
    expect(violation('a', '123+nintendom1@users.noreply.github.com')).toBeNull();
    expect(violation('a', 'nintendom1@users.noreply.github.com')).toBeNull();
    expect(violation('Claude', 'noreply@anthropic.com')).toBeNull();
    expect(violation('dependabot[bot]', 'x@example.com')).toBeNull();
    expect(violation('GitHub', 'noreply@github.com')).toBeNull();
  });

  it('applies private patterns', () => {
    expect(violation('Jane Doe', 'jd@corp.example', [/jane doe/i])).toMatch(/private/);
  });
});

describe('private patterns', () => {
  it('accepts the gitleaks-style (?i) prefix and matches case-insensitively', () => {
    const [re] = privatePatterns({ PRIVATE_PATTERNS: '(?i)abc\\.test' }, 'missing.toml');
    expect(violation('x', 'ABC.test', [re])).toMatch(/private/);
  });

  it('reports an invalid pattern without echoing it', () => {
    expect(() => privatePatterns({ PRIVATE_PATTERNS: '(unclosed-secret' }, 'missing.toml')).toThrow(
      /pattern #1/,
    );
  });
});
