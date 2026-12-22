import type { ComponentType } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { session } from '../account/client';
import { archivedBoards, dispatch } from '../boards/store';
import { systemReducedMotion } from '../motion/reducedMotion';
import { OfflinePane } from './OfflinePane';
import { settings, updateSettings } from './settings';

type Pane = ComponentType<{ onBack: () => void }>;
const accountPanes = {
  account: () => import('../account/AccountPane'),
  agents: () => import('../account/AgentsPane'),
};

/** Loaded when opened, because these bring Convex with them. */
function AccountPart({ part, onBack }: { part: keyof typeof accountPanes; onBack: () => void }) {
  const [Loaded, setLoaded] = useState<{ Pane: Pane } | null>(null);
  const [failed, setFailed] = useState(false);
  const load = () => {
    setFailed(false);
    accountPanes[part]().then(
      (m) => setLoaded({ Pane: m.default }),
      () => setFailed(true),
    );
  };
  useEffect(load, []);
  if (Loaded) return <Loaded.Pane onBack={onBack} />;
  return (
    <div class="settings">
      <button type="button" class="pane-back" onClick={onBack}>
        <span aria-hidden="true">‹</span> Settings
      </button>
      <p role="status">{failed ? "This page couldn't be loaded." : 'Loading…'}</p>
      {failed && (
        <button type="button" class="overlay-button pane-button" onClick={load}>
          Try again
        </button>
      )}
    </div>
  );
}

/** Only there while something is archived. Focus moves to the message, as the button goes away. */
function ArchivedBoards() {
  const [message, setMessage] = useState('');
  const status = useRef<HTMLParagraphElement>(null);
  const restore = (boardUid: string, name: string) => {
    if (!dispatch({ type: 'board.update', boardUid, patch: { archived: false } })) return;
    setMessage(`${name} is back in the menu.`);
    status.current?.focus();
  };
  const archived = archivedBoards.value;
  return (
    <>
      {archived.length > 0 && (
        <>
          <h2>Archived boards</h2>
          <div class="info-list">
            {archived.map((b) => (
              <div class="info-row" key={b.uid}>
                <span class="info-name">
                  {b.icon} {b.name}
                </span>
                <button
                  type="button"
                  class="overlay-button pane-button"
                  aria-label={`Restore ${b.name}`}
                  onClick={() => restore(b.uid, b.name)}
                >
                  Restore
                </button>
              </div>
            ))}
          </div>
        </>
      )}
      <p ref={status} class="setting-note" role="status" tabIndex={-1}>
        {message}
      </p>
    </>
  );
}

export function SettingsView() {
  const [pane, setPane] = useState<'offline' | keyof typeof accountPanes | null>(null);
  if (pane === 'offline') return <OfflinePane onBack={() => setPane(null)} />;
  if (pane) return <AccountPart part={pane} onBack={() => setPane(null)} />;
  return (
    <div class="settings">
      <h2>Sync and agents</h2>
      <button type="button" class="setting-row" onClick={() => setPane('account')}>
        <span>Account</span>
        <span class="info-value">
          {session.value === 'in' ? 'Signed in' : 'Signed out'} <span aria-hidden="true">›</span>
        </span>
      </button>
      <button type="button" class="setting-row" onClick={() => setPane('agents')}>
        <span>Agents</span>
        <span aria-hidden="true">›</span>
      </button>
      <h2>Accessibility</h2>
      <label class="setting-row">
        <span>Reduced motion</span>
        <input
          type="checkbox"
          role="switch"
          checked={settings.value.reducedMotion}
          onChange={(e) => updateSettings({ reducedMotion: e.currentTarget.checked })}
        />
      </label>
      <p class="setting-note">
        Turns off decorative animation. The menu still slides smoothly.
        {systemReducedMotion.value &&
          ' Your device already asks for reduced motion, so it is on either way.'}
      </p>
      <h2>Offline</h2>
      <button type="button" class="setting-row" onClick={() => setPane('offline')}>
        <span>Offline and storage</span>
        <span aria-hidden="true">›</span>
      </button>
      <ArchivedBoards />
    </div>
  );
}
