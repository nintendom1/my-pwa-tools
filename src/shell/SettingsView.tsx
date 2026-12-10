import { systemReducedMotion } from '../motion/reducedMotion';
import { settings, updateSettings } from './settings';

export function SettingsView() {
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
        Turns off decorative animation. Swiping the menu still follows your finger.
        {systemReducedMotion.value &&
          ' Your device already asks for reduced motion, so it is on either way.'}
      </p>
    </div>
  );
}
