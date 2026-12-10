/** Experimental presets. They only ever feed previews; production tokens are never written. */
import {
  cloneTokens,
  fieldSpecs,
  getField,
  setField,
  type FieldKey,
  type MotionTokens,
} from '../../motion/tokens';

const KEY = 'pwa-tools:branding-presets';
const FORMAT = 'pwa-motion-preview';
const fieldKeys = Object.keys(fieldSpecs) as FieldKey[];

export type Preset = Partial<Record<FieldKey, number>>;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);

/** Keep only known parameters with finite numbers, clamped to their ranges. */
export function sanitizePreset(raw: unknown): Preset {
  const out: Preset = {};
  if (!isRecord(raw)) return out;
  for (const key of fieldKeys) {
    const v = raw[key];
    if (typeof v !== 'number' || !Number.isFinite(v)) continue;
    out[key] = Math.min(fieldSpecs[key].max, Math.max(fieldSpecs[key].min, v));
  }
  return out;
}

export const toPreset = (t: MotionTokens): Preset =>
  Object.fromEntries(fieldKeys.map((k) => [k, getField(t, k)]));

/** Defaults with a preset's values on top. */
export function applyPreset(preset: Preset): MotionTokens {
  return fieldKeys.reduce((t, k) => {
    const v = preset[k];
    return v === undefined ? t : setField(t, k, v);
  }, cloneTokens());
}

export function parsePresets(raw: string | null): Record<string, Preset> {
  try {
    const data: unknown = JSON.parse(raw ?? 'null');
    if (!isRecord(data) || data.version !== 1 || !isRecord(data.presets)) return {};
    return Object.fromEntries(
      Object.entries(data.presets).map(([name, p]) => [name, sanitizePreset(p)]),
    );
  } catch {
    return {};
  }
}

export function loadPresets(): Record<string, Preset> {
  try {
    return parsePresets(localStorage.getItem(KEY));
  } catch {
    return {};
  }
}

/** Returns false if storage refused, in which case presets last for this visit only. */
export function storePresets(presets: Record<string, Preset>): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify({ version: 1, presets }));
    return true;
  } catch {
    return false;
  }
}

export const exportJson = (tokens: MotionTokens): string =>
  JSON.stringify({ format: FORMAT, version: 1, tokens }, null, 2);

/** Read a file made by `exportJson`; null if it is something else. */
export function importJson(text: string): Preset | null {
  try {
    const data: unknown = JSON.parse(text);
    if (!isRecord(data) || data.format !== FORMAT || data.version !== 1) return null;
    const tokens = data.tokens;
    if (!isRecord(tokens)) return null;
    return sanitizePreset(
      Object.assign({}, ...['menu', 'echo', 'loading'].map((g) => tokens[g] ?? {})),
    );
  } catch {
    return null;
  }
}
