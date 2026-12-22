/** Where an agent app sends the owner to ask for access: `#/approve/<requestId>`. */
import { useSignal } from '@preact/signals';
import { useEffect, useRef, useState } from 'preact/hooks';
import { api } from '../../convex/_generated/api';
import { holdUpdate } from '../shell/sw';
import { isSignedOutError, within } from './account';
import { reduce, type Answer, type Event, type Request, type State } from './approval';
import { BACKEND, closeConnection, connect, session } from './client';
import { SignIn } from './parts';

const REASONS: Record<string, string> = {
  'unknown-app': 'Only apps from Claude and ChatGPT can connect. This request came from elsewhere.',
  busy: 'There were too many requests. Wait a minute, then connect again from the app.',
  unavailable: "The app's details couldn't be read. Connect again from the app.",
  'bad-request':
    'The app sent a request we can\'t use. Check that its address is the one in Settings > Agents, including "/mcp".',
  framed: 'For safety, access can only be allowed in its own window, not inside another page.',
  'no-backend': "Syncing isn't set up in this version of the app, so agents can't connect.",
};

function firstState(page: string): State {
  if (window.top !== window.self) return { at: 'failed', reason: 'framed' };
  if (page.startsWith('error-')) return { at: 'failed', reason: page.slice('error-'.length) };
  if (!BACKEND) return { at: 'failed', reason: 'no-backend' };
  return { at: session.peek() === 'in' ? 'loading' : 'signedOut' };
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export default function ApprovePage({ page: requestId }: { page: string }) {
  // A signal, so that the second of two quick taps already sees what the first one did.
  const state = useSignal<State>(firstState(requestId));
  const send = (event: Event) => (state.value = reduce(state.peek(), event));
  const looking = useRef(0);

  /** Asks where the request stands until there is an answer. */
  const look = async () => {
    const mine = ++looking.current;
    for (let tries = 0; ; tries++) {
      await pause(Math.min(tries * 1000, 5000));
      if (mine !== looking.current) return;
      try {
        const standing = await within(
          connect().then((c) => c.mutation(api.approvals.read, { requestId })),
          6000,
        );
        if (mine === looking.current) send({ type: 'standing', standing });
        return;
      } catch (e) {
        if (mine !== looking.current) return;
        if (isSignedOutError(e)) return void send({ type: 'signedOut' });
        if (tries === 3) send({ type: 'stuck' });
        // It may have died without a word, as when a phone changes networks. Ask on a new one.
        await closeConnection();
      }
    }
  };

  const answer = async (choice: Answer, access: 'read' | 'write') => {
    if (state.peek().at !== 'ask') return;
    looking.current++;
    send({ type: 'send', answer: choice });
    const reply = connect().then((c) =>
      choice === 'approve'
        ? c.mutation(api.approvals.approve, { requestId, access })
        : c.mutation(api.approvals.deny, { requestId }),
    );
    // Even if it comes after we stopped waiting: a late success is still a success.
    const heard = reply.then((standing) => void send({ type: 'standing', standing }));
    try {
      await within(heard, 8000);
    } catch (e) {
      if (isSignedOutError(e)) return void send({ type: 'signedOut' });
      send({ type: 'noReply' });
      if (state.peek().at === 'checking') void look();
    }
  };

  const continueSignedIn = () => {
    if (state.peek().at !== 'signedOut') return;
    send({ type: 'signedIn' });
    void look();
  };

  useEffect(() => {
    if (state.peek().at === 'loading') void look();
    const release = holdUpdate(); // no reload for a new version in the middle of this
    return () => {
      looking.current++;
      release();
    };
  }, []);

  // Signed in from another tab.
  const signedIn = session.value === 'in';
  useEffect(() => {
    if (signedIn) continueSignedIn();
  }, [signedIn]);

  // Back from the app may bring this page back exactly as it was left.
  const [cameBack, setCameBack] = useState(false);
  useEffect(() => {
    const shown = (e: PageTransitionEvent) => e.persisted && setCameBack(true);
    window.addEventListener('pageshow', shown);
    return () => window.removeEventListener('pageshow', shown);
  }, []);

  const s = state.value;
  return (
    <div class="settings account approve">
      <div role="status">
        <Message state={s} cameBack={cameBack} />
      </div>
      {s.at === 'returning' && !cameBack && <Leave url={s.url} app={s.app} />}
      {s.at === 'done' && s.url && (
        <a class="overlay-button primary pane-button" href={s.url}>
          Return to the app
        </a>
      )}
      {(s.at === 'loading' || s.at === 'checking') && s.stuck && (
        <button
          type="button"
          class="overlay-button pane-button"
          onClick={() => {
            send({ type: 'retry' });
            void look();
          }}
        >
          Check again
        </button>
      )}
      {s.at === 'signedOut' && <SignIn onDone={continueSignedIn} />}
      {(s.at === 'ask' || s.at === 'working' || s.at === 'checking') && (
        <Ask
          request={s.request}
          busy={s.at !== 'ask'}
          onAnswer={(choice, access) => void answer(choice, access)}
        />
      )}
    </div>
  );
}

function Message({ state: s, cameBack }: { state: State; cameBack: boolean }) {
  switch (s.at) {
    case 'loading':
      return <p>{s.stuck ? "Can't reach the server. Check your connection." : 'Loading…'}</p>;
    case 'signedOut':
      return (
        <>
          <h2>An app wants to connect</h2>
          <p>Sign in to see which one. Then you decide.</p>
        </>
      );
    case 'ask':
      return s.again ? <p>Your answer didn't arrive. Try again.</p> : null;
    case 'working':
      return <p>{s.answer === 'approve' ? 'Allowing…' : 'Denying…'}</p>;
    case 'checking':
      return (
        <p>
          {s.stuck
            ? 'Still checking. Your answer may have arrived already. Is your connection working?'
            : 'Checking…'}
        </p>
      );
    case 'returning':
    case 'done': {
      if (s.at === 'returning' && !cameBack)
        return (
          <h2>
            {s.approved ? 'Approved' : 'Denied'}. Returning to {s.app}…
          </h2>
        );
      if (s.at === 'done' && s.url)
        return <h2>{s.approved ? 'Approved' : 'Denied'}. Return to the app to finish.</h2>;
      return <h2>Already {s.approved ? 'approved' : 'denied'}. You can close this tab.</h2>;
    }
    case 'expired':
      return <h2>This request has expired. Connect again from the app.</h2>;
    case 'failed':
      return (
        <>
          <h2>This app can't connect</h2>
          <p>{REASONS[s.reason] ?? 'Connect again from the app.'}</p>
        </>
      );
  }
}

/** Goes back to the app, once. The button is for browsers that don't move by themselves. */
function Leave({ url, app }: { url: string; app: string }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    location.assign(url);
    const t = window.setTimeout(() => setSlow(true), 3000);
    return () => clearTimeout(t);
  }, []);
  return slow ? (
    <a class="overlay-button primary pane-button" href={url}>
      Continue to {app}
    </a>
  ) : null;
}

function Ask({
  request,
  busy,
  onAnswer,
}: {
  request: Request;
  busy: boolean;
  onAnswer: (choice: Answer, access: 'read' | 'write') => void;
}) {
  const [access, setAccess] = useState<'read' | 'write'>('read');
  const option = (value: 'read' | 'write', title: string, text: string) => (
    <label class="account-option">
      <input
        type="radio"
        name="access"
        checked={access === value}
        disabled={busy}
        onChange={() => setAccess(value)}
      />
      <span>
        <strong>{title}</strong>
        <span class="setting-note">{text}</span>
      </span>
    </label>
  );
  return (
    <>
      <h2>{request.clientName} wants to use My PWA Tools</h2>
      <div class="info-list">
        <div class="info-row">
          <span>App identified by</span>
          <span class="info-value">{request.clientHost}</span>
        </div>
        <div class="info-row">
          <span>You return to</span>
          <span class="info-value">{request.redirectHost}</span>
        </div>
      </div>
      <p class="offline-banner" role="note">
        Allow it only if you just started connecting it yourself.
        {request.local &&
          ' This app runs on this computer, where another program could pretend to be it.'}
      </p>
      <fieldset class="account-options">
        <legend>What may it do?</legend>
        {option('read', 'Read only', 'See your boards, cards and comments.')}
        {option(
          'write',
          'Read and write',
          'Also add, change, move and archive them. It can never delete.',
        )}
      </fieldset>
      <p class="setting-note">
        This covers all of My PWA Tools, including tools added later. You can disconnect it at any
        time in Settings &gt; Agents.
      </p>
      <div class="info-actions">
        <button
          type="button"
          class="overlay-button primary pane-button"
          disabled={busy}
          onClick={() => onAnswer('approve', access)}
        >
          Allow
        </button>
        <button
          type="button"
          class="overlay-button pane-button"
          disabled={busy}
          onClick={() => onAnswer('deny', access)}
        >
          Deny
        </button>
      </div>
    </>
  );
}
