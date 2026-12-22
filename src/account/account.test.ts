import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Canceled, prompt, prompting } from './account';

describe('passkey prompt', () => {
  beforeEach(() => vi.stubGlobal('PublicKeyCredential', () => undefined));

  // As Bitwarden's extension does when its window never appears.
  const never = () => new Promise<string>(() => undefined);

  it('stops waiting when canceled, even if nothing ever answers', async () => {
    const waiting = prompt(false, never);
    expect(prompting.value).toMatchObject({ making: false });
    prompting.value!.cancel();
    await expect(waiting).rejects.toBeInstanceOf(Canceled);
    expect(prompting.value).toBeNull();
  });

  it('gives way to a newer prompt', async () => {
    const old = prompt(false, never);
    const next = prompt(true, () => Promise.resolve('passkey'));
    await expect(old).rejects.toBeInstanceOf(Canceled);
    await expect(next).resolves.toBe('passkey');
    expect(prompting.value).toBeNull();
  });
});
