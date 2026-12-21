import { useState } from 'preact/hooks';
import { systemReducedMotion } from '../motion/reducedMotion';
import { OfflinePane } from './OfflinePane';
import { settings, updateSettings } from './settings';

export function SettingsView() {
  const [pane, setPane] = useState<'offline' | null>(null);
  if (pane === 'offline') return <OfflinePane onBack={() => setPane(null)} />;
  return (
    <div class="settings">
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
    </div>
  );
}
