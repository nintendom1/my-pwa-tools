import { echoTotalMs } from '../../motion/echo';
import { cascadeMs } from '../../motion/holo';
import { springSettleMs } from '../../motion/spring';
import type { FieldKey, MotionTokens } from '../../motion/tokens';

export type EntryId =
  | 'GlassMorph'
  | 'GesturePull'
  | 'HoloWash'
  | 'GlyphBlink'
  | 'ContentEcho'
  | 'BlurThrough'
  | 'DualRingLoader'
  | 'Playground';

export type ProgressMode = 'unknown' | 'measured' | 'adaptive';

export interface Simulation {
  latency: number;
  progressMode: ProgressMode;
}

export interface Entry {
  id: EntryId;
  title: string;
  description: string;
  usage: string;
  fields: FieldKey[];
  simulation?: ('latency' | 'progressMode')[];
  /** length of the isolated timeline; absent for the live playground */
  duration?: (t: MotionTokens, sim: Simulation) => number;
}

export const DEMO_ROWS = 5;

/** Length of the opening half of the GlassMorph preview; closing takes as long again. */
export const glassOpenMs = ({ menu: m }: MotionTokens): number =>
  Math.max(700, springSettleMs(600, m.heightSpringStiffness, m.heightSpringDamping) + 200);

const spring: FieldKey[] = [
  'heightSpringStiffness',
  'heightSpringDamping',
  'springStiffness',
  'springDamping',
  'maxWidthPx',
];

const patterns: Entry[] = [
  {
    id: 'GlassMorph',
    title: 'GlassMorph',
    description: 'The round menu button grows into a glass surface, then shrinks back.',
    usage: 'A control that expands into a panel from the same spot.',
    fields: [...spring, 'backdropBlurPx', 'paddingLeftPx', 'paddingRightPx'],
    duration: (t) => 2 * glassOpenMs(t),
  },
  {
    id: 'GesturePull',
    title: 'GesturePull',
    description:
      'Content hangs off the moving right edge and is clipped on the left. Drag the preview to pull, hold and reverse.',
    usage: 'Panels pulled out by a finger.',
    fields: spring,
    duration: () => 1600,
  },
  {
    id: 'HoloWash',
    title: 'HoloWash',
    description: 'A holographic flicker of opacity and blur across each row, top to bottom.',
    usage: 'Rows materialising as a menu opens.',
    fields: ['washIntensityPercent', 'blinkMs', 'rowCascadeMs'],
    duration: (t) => cascadeMs(DEMO_ROWS, t.menu),
  },
  {
    id: 'GlyphBlink',
    title: 'GlyphBlink',
    description: 'Each character and icon blips in on its own, without ever moving.',
    usage: 'Runs together with HoloWash on menu rows.',
    fields: ['glyphIntensityPercent', 'blinkMs', 'rowCascadeMs', 'glyphIntervalMs'],
    duration: (t) => cascadeMs(DEMO_ROWS, t.menu),
  },
  {
    id: 'ContentEcho',
    title: 'ContentEcho',
    description: 'Two afterimages of the chosen icon and label expand and fade. Tap a row.',
    usage: 'Acknowledging a choice without delaying it.',
    fields: [
      'durationMs',
      'scalePercent',
      'initialOpacityPercent',
      'count',
      'intervalMs',
      'secondaryOpacityMultiplier',
    ],
    duration: (t) => echoTotalMs(t.echo),
  },
  {
    id: 'BlurThrough',
    title: 'BlurThrough',
    description: 'The old workspace blurs while the next loads, then the new one resolves.',
    usage: 'Any load that may take longer than the overlay delay.',
    fields: ['blurPx', 'enterMs', 'resolveMs', 'overlayOpacityPercent', 'delayMs'],
    simulation: ['latency'],
    duration: (t, sim) => sim.latency + t.loading.resolveMs,
  },
  {
    id: 'DualRingLoader',
    title: 'DualRingLoader',
    description: 'Inner ring shows activity. Outer ring fills only when progress is measurable.',
    usage: 'Loading feedback. Never show a percentage that is not measured.',
    fields: ['spinPeriodMs', 'diameterPx'],
    simulation: ['progressMode', 'latency'],
    duration: (t, sim) => (sim.progressMode === 'unknown' ? t.loading.spinPeriodMs : sim.latency),
  },
];

export const catalog: Entry[] = [
  ...patterns,
  {
    id: 'Playground',
    title: 'Combined playground',
    description: 'The real shell running simulated tools. All loading and progress is simulated.',
    usage: 'Checking how the patterns behave together.',
    fields: patterns.flatMap((e) => e.fields).filter((f, i, all) => all.indexOf(f) === i),
    simulation: ['latency', 'progressMode'],
  },
];

/** Simulated progress for a load `elapsed` ms in. Adaptive loads become measurable at 30%. */
export function simulatedProgress(elapsed: number, sim: Simulation): number | null {
  const p = Math.min(1, elapsed / sim.latency);
  if (sim.progressMode === 'unknown') return null;
  if (sim.progressMode === 'adaptive' && p < 0.3) return null;
  return p;
}
