import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { prompting, setUp, signIn } from './account';
import './account.css';
import { useTask } from './hooks';

export function Pane({ onBack, children }: { onBack: () => void; children: ComponentChildren }) {
  return (
    <div class="settings account">
      <button type="button" class="pane-back" onClick={onBack}>
        <span aria-hidden="true">‹</span> Settings
      </button>
      {children}
    </div>
  );
}

export const NotSetUp = () => (
  <p>Syncing isn't set up in this version of the app. Your boards stay on this device.</p>
);

/** Always on the page, so screen readers notice when the text arrives. */
export const Problems = ({ children }: { children: ComponentChildren }) => (
  <p class="account-problem" role="alert">
    {children}
  </p>
);

/** While a passkey prompt is open: a way out, and what to do if nothing appeared. */
export function PromptHelp() {
  const open = prompting.value;
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    setSlow(false);
    if (!open) return;
    const t = window.setTimeout(() => setSlow(true), 5000);
    return () => clearTimeout(t);
  }, [open]);
  return (
    <>
      <div role="status">
        {open && slow && (
          <p class="setting-note">
            No passkey prompt? Your password manager may be holding it. Look for its window or open
            it from the toolbar.{' '}
            {!open.making &&
              "If your passkey isn't in it, cancel, turn off its passkeys for this site, reload and try again."}
          </p>
        )}
      </div>
      {open && (
        <button type="button" class="overlay-button pane-button" onClick={open.cancel}>
          Cancel
        </button>
      )}
    </>
  );
}

/** Asks once more before doing something. The question goes away by itself. */
export function ConfirmButton({
  label,
  name,
  sure,
  note,
  disabled,
  onConfirm,
}: {
  label: string;
  /** What it is about, for screen readers in a list. */
  name?: string;
  sure: string;
  note?: ComponentChildren;
  disabled: boolean;
  onConfirm: () => void;
}) {
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    if (!asking) return;
    const t = window.setTimeout(() => setAsking(false), 10_000);
    return () => clearTimeout(t);
  }, [asking]);
  const text = asking ? sure : label;
  return (
    <div class="info-actions">
      {asking && note && <p class="setting-note">{note}</p>}
      <button
        type="button"
        class={`overlay-button pane-button${asking ? ' danger' : ''}`}
        aria-label={name && `${text}: ${name}`}
        disabled={disabled}
        onClick={() => {
          setAsking(!asking);
          if (asking) onConfirm();
        }}
      >
        {text}
      </button>
      {asking && (
        <button
          type="button"
          class="overlay-button pane-button"
          disabled={disabled}
          onClick={() => setAsking(false)}
        >
          Cancel
        </button>
      )}
    </div>
  );
}

/** Signing in, and the first passkey. Used in Settings and on the approval page. */
export function SignIn({ onDone }: { onDone?: () => void }) {
  const { busy, error, run } = useTask();
  const [withCode, setWithCode] = useState(false);
  const [code, setCode] = useState('');
  const [saved, setSaved] = useState(false);

  const start = async () => {
    if (await run('in', signIn)) onDone?.();
  };
  const useCode = async (e: Event) => {
    e.preventDefault();
    if (!(await run('code', () => setUp(code.trim())))) return;
    setSaved(true);
    setWithCode(false);
    setCode('');
    // Some browsers want another tap before a second prompt. Then the note below says so.
    await start();
  };

  return (
    <div class="account-sign-in">
      {saved && <p role="status">Your passkey is saved. Sign in with it to finish.</p>}
      <button
        type="button"
        class="overlay-button primary pane-button"
        disabled={busy !== null}
        onClick={() => void start()}
      >
        {busy === 'in' ? 'Signing in…' : 'Sign in with a passkey'}
      </button>
      {!saved && (
        <button
          type="button"
          class="account-link"
          aria-expanded={withCode}
          onClick={() => setWithCode(!withCode)}
        >
          First time, or lost your passkey? Set up with a code
        </button>
      )}
      {withCode && (
        <form class="account-form" onSubmit={(e) => void useCode(e)}>
          <p>
            On your computer, run <code>npm run setup-code</code> in the project's folder. Type the
            code here within 15 minutes, then approve the passkey.
          </p>
          <label>
            <span>Setup code</span>
            <input
              value={code}
              placeholder="XXXX-XXXX-XXXX"
              autocomplete="off"
              autocapitalize="characters"
              spellcheck={false}
              required
              onInput={(e) => setCode(e.currentTarget.value)}
            />
          </label>
          <button type="submit" class="overlay-button pane-button" disabled={busy !== null}>
            {busy === 'code' ? 'Setting up…' : 'Make my passkey'}
          </button>
        </form>
      )}
      <PromptHelp />
      <Problems>{error}</Problems>
    </div>
  );
}
