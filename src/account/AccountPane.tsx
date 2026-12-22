import { useEffect, useState } from 'preact/hooks';
import { me, outbox } from '../boards/store';
import { addPasskey, passkeys, readName, removePasskey, rename } from './account';
import { BACKEND, connect, session, signOut } from './client';
import { useAnswer, useTask } from './hooks';
import { ConfirmButton, NotSetUp, Pane, Problems, PromptHelp, SignIn } from './parts';

/** Settings > Account. */
export default function AccountPane({ onBack }: { onBack: () => void }) {
  // Connected before the first tap: a browser may refuse a passkey prompt that comes too late.
  useEffect(() => {
    if (BACKEND) void connect().catch(() => undefined);
  }, []);
  return (
    <Pane onBack={onBack}>
      {!BACKEND ? <NotSetUp /> : session.value === 'in' ? <SignedIn /> : <SignedOut />}
    </Pane>
  );
}

function SignedOut() {
  return (
    <>
      <h2>Account</h2>
      <p>
        Sign in to have the same boards on all your devices and to let agents use them. Boards you
        made on this device come along.
      </p>
      <SignIn />
      <p class="setting-note">Without signing in, everything stays on this device.</p>
    </>
  );
}

function SignedIn() {
  const { busy, error, run } = useTask();
  const list = useAnswer(passkeys);
  const [name, setName] = useState(me.value);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    // The name may have changed on another device.
    void readName().then(setName, () => undefined);
  }, []);

  const saveName = async (e: Event) => {
    e.preventDefault();
    setSaved(await run('name', () => rename(name)));
  };
  // Also after a failure: it may have worked without us hearing about it.
  const change = async (key: string, work: () => Promise<void>) => {
    await run(key, work);
    await list.reload();
  };
  const unsent = outbox.value.length;

  return (
    <>
      <h2>Your name</h2>
      <form class="account-form" onSubmit={(e) => void saveName(e)}>
        <label>
          <span>Shown on your cards and comments</span>
          <input
            value={name}
            maxLength={80}
            autocomplete="off"
            required
            onInput={(e) => {
              setName(e.currentTarget.value);
              setSaved(false);
            }}
          />
        </label>
        <button
          type="submit"
          class="overlay-button pane-button"
          disabled={busy !== null || name.trim() === me.value}
        >
          {busy === 'name' ? 'Saving…' : saved ? 'Saved' : 'Save'}
        </button>
      </form>

      <h2>Passkeys</h2>
      <div class="info-list">
        {list.value?.map((p) => (
          <div class="info-row" key={p.passkeyId}>
            <span class="info-name">{p.name ?? 'Passkey'}</span>
            <span class="info-value">Added {new Date(p.createdAt).toLocaleDateString()}</span>
            {list.value!.length > 1 && (
              <ConfirmButton
                label="Remove"
                name={p.name ?? 'Passkey'}
                sure="Remove it"
                note="You confirm this with one of your other passkeys."
                disabled={busy !== null}
                onConfirm={() => void change(p.passkeyId, () => removePasskey(p.passkeyId))}
              />
            )}
          </div>
        )) ?? <div class="info-row">{list.error || 'Loading…'}</div>}
      </div>
      <button
        type="button"
        class="overlay-button pane-button"
        disabled={busy !== null}
        onClick={() => void change('add', addPasskey)}
      >
        {busy === 'add' ? 'Adding…' : 'Add a passkey'}
      </button>
      <p class="setting-note">
        On a new device, sign in by scanning the code it shows with your phone. Then add a passkey
        here, so the device can sign in by itself. You are asked for a passkey you already have
        first. One kept in your password manager works wherever you use it.
      </p>
      <PromptHelp />
      <Problems>{error}</Problems>

      <h2>This device</h2>
      <ConfirmButton
        label={busy === 'out' ? 'Signing out…' : 'Sign out'}
        sure="Sign out and erase"
        note={
          <>
            This removes your boards from this device. They stay on your account.
            {unsent > 0 && (
              <strong>
                {' '}
                {unsent === 1 ? '1 edit has' : `${unsent} edits have`} not been sent yet and will be
                lost.
              </strong>
            )}
          </>
        }
        disabled={busy !== null}
        onConfirm={() => void run('out', signOut)}
      />
    </>
  );
}
