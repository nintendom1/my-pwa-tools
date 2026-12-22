import type { ComponentChildren } from 'preact';
import { useRef, useState } from 'preact/hooks';
import { agents, disconnect, type Agent } from './account';
import { BACKEND, BACKEND_SITE, session } from './client';
import { useAnswer, useTask } from './hooks';
import { ConfirmButton, NotSetUp, Pane, Problems, SignIn } from './parts';

/** Settings > Agents. */
export default function AgentsPane({ onBack }: { onBack: () => void }) {
  return (
    <Pane onBack={onBack}>
      {!BACKEND ? (
        <NotSetUp />
      ) : session.value === 'in' ? (
        <>
          <Connected />
          <Guide address={`${BACKEND_SITE}/mcp`} />
        </>
      ) : (
        <>
          <h2>Agents</h2>
          <p>Agents such as Claude and ChatGPT can use your boards. Sign in to connect them.</p>
          <SignIn />
        </>
      )}
    </Pane>
  );
}

const date = (at: number) => new Date(at).toLocaleDateString();
/** The server keeps the last use to the hour, so "today" is as exact as it should look. */
const lastUsed = (at?: number) =>
  !at ? 'Not used yet' : date(at) === date(Date.now()) ? 'Used today' : `Last used ${date(at)}`;

function Connected() {
  const { busy, error, run } = useTask();
  const list = useAnswer(agents);
  const end = async (agent: Agent) => {
    await run(agent.id, () => disconnect(agent.id));
    await list.reload();
  };
  return (
    <>
      <h2>Connected agents</h2>
      <div class="info-list">
        {list.value?.map((agent) => (
          <div class="info-row" key={agent.id}>
            <span class="info-name">
              {agent.name}
              <span class="account-detail">
                {agent.host}, added {date(agent.createdAt)}
              </span>
            </span>
            <span class="info-value">
              {agent.access === 'write' ? 'Read and write' : 'Read only'}
              <span class="account-detail">{lastUsed(agent.lastUsedAt)}</span>
            </span>
            <ConfirmButton
              label="Disconnect"
              name={agent.name}
              sure="Disconnect it"
              note="It loses access at once. What it wrote stays."
              disabled={busy !== null}
              onConfirm={() => void end(agent)}
            />
          </div>
        ))}
        {!list.value?.length && (
          <div class="info-row">
            {list.error || (list.value ? 'None yet. Connect one below.' : 'Loading…')}
          </div>
        )}
      </div>
      <Problems>{error}</Problems>
    </>
  );
}

/** Something to paste elsewhere. Selectable, in case the browser refuses to copy. */
function Copy({ text, what }: { text: string; what: string }) {
  const [state, setState] = useState<'' | 'Copied' | 'Select it to copy'>('');
  const code = useRef<HTMLElement>(null);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setState('Copied');
    } catch {
      getSelection()?.selectAllChildren(code.current!);
      setState('Select it to copy');
    }
    setTimeout(() => setState(''), 2500);
  };
  return (
    <div class="account-copy">
      <code ref={code}>{text}</code>
      <button
        type="button"
        class="overlay-button"
        aria-label={`Copy ${what}`}
        onClick={() => void copy()}
      >
        Copy
      </button>
      <span class="setting-note" role="status">
        {state}
      </span>
    </div>
  );
}

const App = ({ name, children }: { name: string; children: ComponentChildren }) => (
  <details class="account-app">
    <summary>{name}</summary>
    {children}
  </details>
);
const Out = ({ href, children }: { href: string; children: ComponentChildren }) => (
  <a href={href} target="_blank" rel="noreferrer">
    {children}
  </a>
);

/** The menu names come from each app's own help pages. Sources and dates are in docs/agents.md. */
function Guide({ address }: { address: string }) {
  return (
    <>
      <h2>Connect an agent</h2>
      <p>Every app needs this address:</p>
      <Copy text={address} what="the address" />
      <p class="setting-note">
        The app then opens a page here where you choose what it may do and tap Allow.
      </p>

      <App name="Claude (web, desktop and phone)">
        <ol>
          <li>
            On a computer, open{' '}
            <Out href="https://claude.ai/customize/connectors">Claude's connectors</Out>.
          </li>
          <li>
            Select <b>Add</b>, then <b>Add custom connector</b>.
          </li>
          <li>
            Paste the address and select <b>Continue</b>. Keep the sign-in options it detects.
          </li>
          <li>
            Select <b>Add</b>, then <b>Connect</b> if it shows, and allow access.
          </li>
          <li>
            In a chat, use the <b>+</b> button, then <b>Connectors</b>, to switch it on or off.
          </li>
        </ol>
        <p>It is then also in the Claude app on your phone.</p>
      </App>

      <App name="ChatGPT">
        <ol>
          <li>
            On a computer, open <Out href="https://chatgpt.com/plugins">ChatGPT's plugins</Out>.
          </li>
          <li>
            Select the plus button, then <b>Add custom MCP server</b>.
          </li>
          <li>
            Enter the name My PWA Tools. Under <b>Connection</b>, paste the address.
          </li>
          <li>Choose OAuth if it asks how to sign in.</li>
          <li>
            Select <b>I understand and want to continue</b>, then <b>Create as a plugin</b>, and
            allow access.
          </li>
          <li>In a chat, type @ and pick My PWA Tools.</li>
        </ol>
        <p>
          This works on the web only, and ChatGPT may ask before each change. OpenAI's help lists
          Business, Enterprise and Edu plans. If you don't see the option, your plan may not have
          it.
        </p>
      </App>

      <App name="Claude Code">
        <ol>
          <li>
            Run this in a terminal:
            <Copy
              text={`claude mcp add --transport http --scope user my-pwa-tools ${address}`}
              what="the Claude Code command"
            />
          </li>
          <li>
            In Claude Code, type <code>/mcp</code>, pick my-pwa-tools and sign in.
          </li>
        </ol>
      </App>

      <App name="Codex">
        <ol>
          <li>
            Run this in a terminal:
            <Copy
              text={`codex mcp add my-pwa-tools --url ${address}`}
              what="the first Codex command"
            />
          </li>
          <li>
            Then sign in, if it did not ask yet:
            <Copy text="codex mcp login my-pwa-tools" what="the second Codex command" />
          </li>
        </ol>
      </App>

      <h2>Try it</h2>
      <p>Ask your agent:</p>
      <Copy
        text="List my boards in My PWA Tools, then tell me which cards need my attention first and why."
        what="the prompt"
      />
    </>
  );
}
