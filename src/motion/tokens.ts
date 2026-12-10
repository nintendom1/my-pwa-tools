/** Motion defaults used across the app. */
const defaults = {
  version: '1.0',
  header: {
    heightPx: 64,
    buttonDiameterPx: 44,
    insetPx: 12,
    titleGapPx: 12,
    titleFontPx: 18,
    titleWeight: 600,
    sticky: true,
  },
  menu: {
    maxWidthPx: 280,
    heightSpringStiffness: 420,
    heightSpringDamping: 40,
    backdropBlurPx: 10,
    paddingLeftPx: 10,
    paddingRightPx: 6,
    springStiffness: 420,
    springDamping: 40,
    washIntensityPercent: 50,
    glyphIntensityPercent: 85,
    blinkMs: 430,
    rowCascadeMs: 12,
    glyphIntervalMs: 28,
    contentAnchor: 'right',
    clipSide: 'left',
    closing: 'retract-no-reverse-blink',
  },
  echo: {
    durationMs: 700,
    scalePercent: 175,
    initialOpacityPercent: 60,
    count: 2,
    intervalMs: 65,
    secondaryOpacityMultiplier: 0.65,
    origin: 'center',
    elements: 'icon-and-text-only',
    navigationDelayMs: 0,
  },
  loading: {
    blurPx: 17,
    enterMs: 180,
    resolveMs: 220,
    overlayOpacityPercent: 40,
    spinPeriodMs: 900,
    diameterPx: 88,
    delayMs: 120,
    cancelMinTargetPx: 44,
    indicator: 'dual-ring',
    failure: 'retry-cancel',
  },
  accessibility: { reducedMotion: 'app-preference-or-system', preserveDirectGesture: true },
  desktop: { pinnedSidebar: 'preserve', existingBreakpointPx: 1024, sidebarWidthPx: 280 },
  branding: {
    visibility: 'public',
    scope: 'motion',
    overrides: 'preview-only',
    presets: 'local',
    export: 'json',
    inspector: 'right-pane-or-mobile-sheet',
  },
};

export type MotionTokens = typeof defaults;

function deepFreeze<T extends object>(o: T): Readonly<T> {
  for (const v of Object.values(o)) if (v && typeof v === 'object') deepFreeze(v);
  return Object.freeze(o);
}

/** A mutable copy, for previews that tune values. Production code reads `motionTokens`. */
export const cloneTokens = (t: MotionTokens = defaults): MotionTokens =>
  JSON.parse(JSON.stringify(t)) as MotionTokens;

export const motionTokens: MotionTokens = deepFreeze(cloneTokens());

export type TokenGroup = 'menu' | 'echo' | 'loading';

interface FieldSpec {
  group: TokenGroup;
  label: string;
  min: number;
  max: number;
  step: number;
  unit: string;
}

const f = (
  group: TokenGroup,
  label: string,
  min: number,
  max: number,
  step: number,
  unit = '',
): FieldSpec => ({ group, label, min, max, step, unit });

/** Tunable parameters and the ranges previews may use. */
export const fieldSpecs = {
  heightSpringStiffness: f('menu', 'Vertical spring stiffness', 100, 700, 10),
  heightSpringDamping: f('menu', 'Vertical spring damping', 10, 80, 1),
  maxWidthPx: f('menu', 'Menu width', 180, 320, 5, 'px'),
  backdropBlurPx: f('menu', 'Glass backdrop blur', 0, 24, 1, 'px'),
  paddingLeftPx: f('menu', 'Left padding', 0, 24, 1, 'px'),
  paddingRightPx: f('menu', 'Right padding', 0, 24, 1, 'px'),
  springStiffness: f('menu', 'Horizontal spring stiffness', 100, 700, 10),
  springDamping: f('menu', 'Horizontal spring damping', 10, 80, 1),
  washIntensityPercent: f('menu', 'Holographic wash', 0, 200, 5, '%'),
  glyphIntensityPercent: f('menu', 'Character blips', 0, 100, 5, '%'),
  blinkMs: f('menu', 'Per-row blink duration', 100, 800, 10, 'ms'),
  rowCascadeMs: f('menu', 'Row cascade', 0, 40, 1, 'ms'),
  glyphIntervalMs: f('menu', 'Glyph interval', 16, 80, 1, 'ms'),
  durationMs: f('echo', 'Echo duration', 100, 800, 10, 'ms'),
  scalePercent: f('echo', 'Echo expansion', 105, 200, 5, '%'),
  initialOpacityPercent: f('echo', 'Echo opacity', 20, 100, 5, '%'),
  count: f('echo', 'Echo count', 1, 2, 1),
  intervalMs: f('echo', 'Echo interval', 0, 150, 5, 'ms'),
  secondaryOpacityMultiplier: f('echo', 'Second echo multiplier', 0, 1, 0.05),
  blurPx: f('loading', 'Workspace blur', 0, 24, 1, 'px'),
  enterMs: f('loading', 'Blur-in', 0, 800, 10, 'ms'),
  resolveMs: f('loading', 'Resolve', 0, 800, 10, 'ms'),
  overlayOpacityPercent: f('loading', 'Overlay opacity', 0, 90, 5, '%'),
  spinPeriodMs: f('loading', 'Spinner rotation period', 300, 2000, 50, 'ms'),
  diameterPx: f('loading', 'Indicator diameter', 48, 144, 4, 'px'),
  delayMs: f('loading', 'Overlay delay', 0, 600, 10, 'ms'),
};

export type FieldKey = keyof typeof fieldSpecs;

export function getField(t: MotionTokens, key: FieldKey): number {
  return (t[fieldSpecs[key].group] as unknown as Record<string, number>)[key] as number;
}

/** Returns a new token object with one parameter changed, clamped to its range. */
export function setField(t: MotionTokens, key: FieldKey, value: number): MotionTokens {
  const spec = fieldSpecs[key];
  const next = cloneTokens(t);
  (next[spec.group] as unknown as Record<string, number>)[key] = Math.min(
    spec.max,
    Math.max(spec.min, value),
  );
  return next;
}
