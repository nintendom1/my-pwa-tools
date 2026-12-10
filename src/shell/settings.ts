/** App settings, kept in localStorage. Falls back to memory if storage is unavailable. */
import { signal } from '@preact/signals';

const KEY = 'pwa-tools:settings';

export interface Settings {
  reducedMotion: boolean;
}

export function parseSettings(raw: string | null): Settings {
  try {
    const data = JSON.parse(raw ?? 'null') as { version?: unknown; reducedMotion?: unknown } | null;
    if (data?.version === 1) return { reducedMotion: data.reducedMotion === true };
  } catch {
    // corrupt value: use defaults
  }
  return { reducedMotion: false };
}

function read(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export const settings = signal<Settings>(parseSettings(read()));

export function updateSettings(patch: Partial<Settings>): void {
  settings.value = { ...settings.value, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify({ version: 1, ...settings.value }));
  } catch {
    // private mode or full storage: the setting lasts for this session
  }
}
