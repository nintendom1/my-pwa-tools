import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs script without types
import { violation } from '../scripts/check-identity.mjs';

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
