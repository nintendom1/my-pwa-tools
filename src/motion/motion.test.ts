import { describe, expect, it } from 'vitest';
import { blurTimeline } from './blur';
import type { Clock } from './clock';
import { echoFrame, echoTotalMs } from './echo';
import { cascadeMs, glyphOpacity, segmentGraphemes, washFrame } from './holo';
import { buttonOpacity, contentX } from './menuGeometry';
import { createMenuMotion, type MenuFrame } from './menuMotion';
import { motionTokens, setField, type MotionTokens } from './tokens';

const { menu, echo, loading } = motionTokens;

describe('HoloWash and GlyphBlink', () => {
  it('hits the wash keyframes at 50%', () => {
    const offsets = [0, 0.18, 0.29, 0.44, 0.58, 0.76, 1];
    const frames = offsets.map((p) => washFrame(p, 50));
    [0.5, 0.625, 1, 0.66, 1, 0.895, 1].forEach((o, i) => expect(frames[i]!.opacity).toBeCloseTo(o));
    [1, 0.6, 0.15, 0.45, 0.075, 0, 0].forEach((b, i) => expect(frames[i]!.blur).toBeCloseTo(b));
  });

  it('cascades 430ms rows 12ms apart', () => {
    expect(cascadeMs(7, menu)).toBe(502);
    expect(cascadeMs(8, menu)).toBe(514);
  });

  it('is repeatable at any time and ends fully visible', () => {
    for (let j = 0; j < 20; j++) {
      expect(glyphOpacity(2, j, 200, menu)).toBe(glyphOpacity(2, j, 200, menu));
      expect(glyphOpacity(2, j, cascadeMs(3, menu), menu)).toBe(1);
    }
  });

  it('keeps joined emoji as one glyph', () => {
    expect(segmentGraphemes('a👨‍👩‍👧b')).toEqual(['a', '👨‍👩‍👧', 'b']);
  });
});

describe('ContentEcho', () => {
  it('runs two copies at 60% and 39%, 65ms apart, out to 175%', () => {
    expect(echoFrame(0, 0, echo)).toEqual({ scale: 1, opacity: 0.6 });
    expect(echoFrame(1, 64, echo)).toBeNull();
    expect(echoFrame(1, 65, echo)!.opacity).toBeCloseTo(0.39);
    expect(echoFrame(0, 699.9, echo)!.scale).toBeCloseTo(1.75);
    expect(echoTotalMs(echo)).toBe(765);
  });
});

describe('BlurThrough timeline', () => {
  it('skips the overlay for fast loads and resolves after slow ones', () => {
    expect(blurTimeline(100, 100, loading)).toMatchObject({ showing: false, swapped: true });
    expect(blurTimeline(119, 1000, loading).f).toBe(0);
    expect(blurTimeline(300, 1000, loading).f).toBe(1);
    expect(blurTimeline(1220, 1000, loading).f).toBe(0);
  });
});

/** A clock stepped by hand. */
function manualClock() {
  let time = 0;
  const subs = new Set<(t: number) => void>();
  const clock = {
    now: () => time,
    subscribe: (fn: (t: number) => void) => {
      subs.add(fn);
      return () => void subs.delete(fn);
    },
  } as unknown as Clock;
  const advance = (ms: number) => {
    for (let done = 0; done < ms; done += 16) {
      time += 16;
      for (const fn of [...subs]) fn(time);
    }
  };
  return { clock, advance, busy: () => subs.size > 0 };
}

function setup(reduced = false, tokens: MotionTokens = motionTokens) {
  const { clock, advance, busy } = manualClock();
  let frame!: MenuFrame;
  const motion = createMenuMotion({
    clock,
    tokens: () => tokens,
    reduced: () => reduced,
    size: () => ({ width: 390, height: 700 }),
    rows: () => 3,
    paint: (f) => (frame = f),
    onOpenChange: () => {},
  });
  return { motion, advance, busy, frame: () => frame };
}

describe('pull-out menu', () => {
  it('hangs content off the right edge', () => {
    expect(contentX(100, 280)).toBe(-180);
  });

  it('tracks the finger while height expands on its own', () => {
    const { motion, advance, frame } = setup();
    motion.dragStart();
    motion.dragMove(60);
    advance(600);
    expect(frame()).toMatchObject({ width: 104, height: 700 });
    // the rows finish materialising while held part way
    advance(500);
    expect(frame()).toMatchObject({ width: 104, elapsed: null });
  });

  it('reopens mid-retract without replaying the entrance, then goes idle', () => {
    const { motion, advance, busy, frame } = setup();
    motion.open();
    advance(2000);
    expect(frame()).toMatchObject({ width: 280, expanded: true });
    expect(busy()).toBe(false);
    motion.close();
    advance(64);
    expect(frame().width).toBeLessThan(280);
    motion.open();
    expect(frame().elapsed).toBeNull();
    advance(2000);
    motion.close();
    advance(2000);
    expect(frame()).toMatchObject({ width: 44, height: 44, expanded: false });
  });

  it('contracts the height over time, and reopens from wherever it got to', () => {
    const { motion, advance, frame } = setup();
    motion.open();
    advance(2000);
    motion.close();
    advance(48);
    const partway = frame().height;
    expect(partway).toBeLessThan(700);
    expect(partway).toBeGreaterThan(44);
    motion.open();
    expect(frame().height).toBe(partway);
    advance(2000);
    expect(frame().height).toBe(700);
  });

  it('stays on screen until a slower height spring has finished closing', () => {
    const slow = setField(motionTokens, 'heightSpringStiffness', 100);
    const { motion, advance, busy, frame } = setup(
      false,
      setField(slow, 'heightSpringDamping', 60),
    );
    motion.open();
    advance(5000);
    motion.close();
    advance(500);
    expect(frame()).toMatchObject({ width: 44, expanded: true });
    expect(frame().height).toBeGreaterThan(44);
    advance(5000);
    expect(frame()).toMatchObject({ height: 44, expanded: false });
    expect(busy()).toBe(false);
  });

  it('fades the button in only once the glass is nearly button sized', () => {
    expect(buttonOpacity(280, 700)).toBe(0);
    expect(buttonOpacity(44, 400)).toBe(0); // narrow but still tall
    expect(buttonOpacity(44, 104)).toBeCloseTo(0.5);
    expect(buttonOpacity(44, 44)).toBe(1);
  });

  it('returns to where it was when a drag is cancelled', () => {
    const { motion, advance, frame } = setup();
    motion.dragStart();
    motion.dragMove(200);
    motion.dragCancel();
    advance(2000);
    expect(motion.isOpen()).toBe(false);
    expect(frame().expanded).toBe(false);
  });

  it('with reduced motion still glides on tap and release, without a row cascade', () => {
    const { motion, advance, busy, frame } = setup(true);
    const elapsed: Array<number | null> = [];
    motion.open();
    expect(frame().width).toBeLessThan(280); // not instant
    expect(busy()).toBe(true);
    for (let i = 0; i < 40; i++) {
      advance(16);
      elapsed.push(frame().elapsed);
    }
    expect(frame()).toMatchObject({ width: 280, height: 700, elapsed: null });
    expect(elapsed.every((e) => e === null)).toBe(true);
    expect(busy()).toBe(false);

    motion.dragStart();
    motion.dragMove(-100);
    advance(16);
    expect(frame().width).toBe(180);
    motion.dragEnd(-1); // flick closed: springs from 180, never jumps
    advance(16);
    expect(frame().width).toBeGreaterThan(44);
    expect(frame().width).toBeLessThan(180);
    advance(2000);
    expect(frame()).toMatchObject({ expanded: false, width: 44, height: 44 });
  });
});
