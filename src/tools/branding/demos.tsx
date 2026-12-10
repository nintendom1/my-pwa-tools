/** Isolated previews. Each drives a production primitive from a scrubbable clock. */
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { blurTimeline, paintBlur } from '../../motion/blur';
import { createClock, type Clock } from '../../motion/clock';
import { DualRingLoader } from '../../motion/DualRingLoader';
import { createEchoCopies, emitEcho, paintEcho } from '../../motion/echo';
import { GlassMenu, paintGlass } from '../../motion/GlassMenu';
import { HoloRows } from '../../motion/HoloRows';
import { LoadingPanel } from '../../motion/LoadingPanel';
import { ramp } from '../../motion/math';
import { CLOSED_PX, maxGlassWidth } from '../../motion/menuGeometry';
import { createMenuMotion, type MenuMotion } from '../../motion/menuMotion';
import { springAt } from '../../motion/spring';
import type { MotionTokens } from '../../motion/tokens';
import { useMenuGesture } from '../../motion/useMenuGesture';
import { ToolHeader } from '../../shell/ToolHeader';
import { DEMO_ROWS, glassOpenMs, simulatedProgress, type Entry, type Simulation } from './catalog';
import { SampleWorkspace, simulatedTools } from './samples';

export interface DemoProps {
  entry: Entry;
  tokens: MotionTokens;
  clock: Clock;
  reduced: boolean;
  sim: Simulation;
}

const rows = simulatedTools.slice(0, DEMO_ROWS);
const noop = () => {};

/** Paint at the clock's time, on every frame. Reduced motion just shows the end state. */
function useFrames(
  clock: Clock,
  reduced: boolean,
  end: number,
  paint: (t: number) => void,
  deps: unknown[],
) {
  useLayoutEffect(() => {
    if (reduced) return paint(end);
    paint(clock.now());
    return clock.subscribe(paint);
  }, [clock, reduced, end, ...deps]);
}

const headerVars = (t: MotionTokens) => ({
  '--header-h': `${t.header.heightPx}px`,
  '--button-d': `${t.header.buttonDiameterPx}px`,
  '--header-inset': `${t.header.insetPx}px`,
  '--title-gap': `${t.header.titleGapPx}px`,
  '--title-size': `${t.header.titleFontPx / 16}rem`,
  '--title-weight': t.header.titleWeight,
});

function MenuDemo({ entry, tokens, clock, reduced }: DemoProps) {
  const root = useRef<HTMLDivElement>(null);
  const glass = useRef<HTMLDivElement>(null);
  const motion = useRef<MenuMotion | null>(null);
  const pull = entry.id === 'GesturePull';
  const end = entry.duration!(tokens, { latency: 0, progressMode: 'unknown' });
  const live = useRef({ tokens, reduced });
  live.current = { tokens, reduced };

  // Isolate each text effect by turning the other one off.
  const shown: MotionTokens = {
    ...tokens,
    menu: {
      ...tokens.menu,
      ...(entry.id === 'HoloWash' && { glyphIntensityPercent: 0 }),
      ...(entry.id === 'GlyphBlink' && { washIntensityPercent: 0 }),
    },
  };

  const size = () => ({
    width: root.current?.clientWidth ?? 390,
    height: (root.current?.clientHeight ?? 420) - 20,
  });

  useFrames(
    clock,
    reduced,
    end,
    (t) => {
      if (!glass.current) return;
      const m = shown.menu;
      const full = maxGlassWidth(size().width, m);
      const span = full - CLOSED_PX;
      let width = full;
      let height = size().height;
      let elapsed: number | null = null;
      let closing = false;
      let closed = false;
      if (entry.id === 'GlassMorph') {
        // open, hold, close
        const since = t - glassOpenMs(shown);
        closing = !reduced && since >= 0;
        const [from, to] = closing ? [full, CLOSED_PX] : [CLOSED_PX, full];
        const at = closing ? since : t;
        width = reduced ? full : springAt(at, from, to, m.springStiffness, m.springDamping);
        const [low, high] = closing ? [height, CLOSED_PX] : [CLOSED_PX, height];
        if (!reduced) {
          height = springAt(at, low, high, m.heightSpringStiffness, m.heightSpringDamping);
        }
        closed = closing && t >= end;
      } else if (pull) {
        // pull out to 65%, hold, reverse to 25%, then let the spring finish the job
        const at =
          t < 500
            ? 0.65 * ramp(t, 500)
            : t < 800
              ? 0.65
              : t < 1100
                ? 0.65 - 0.4 * ramp(t - 800, 300)
                : null;
        width =
          at !== null
            ? CLOSED_PX + span * at
            : springAt(t - 1100, CLOSED_PX + span * 0.25, full, m.springStiffness, m.springDamping);
        if (reduced) width = full;
        if (!reduced) {
          height = springAt(t, CLOSED_PX, height, m.heightSpringStiffness, m.heightSpringDamping);
        }
        elapsed = reduced ? null : t;
      } else {
        elapsed = reduced || t >= end ? null : t;
      }
      glass.current.dataset.open = String(!closing); // brings the menu button back
      paintGlass(
        glass.current,
        { expanded: !closed, width, height, fullWidth: full, elapsed },
        shown,
      );
    },
    [tokens, entry.id],
  );

  // GesturePull is also draggable by hand, using the same controller as the app menu.
  useEffect(() => {
    if (!pull) return;
    const hand = createClock();
    const m = createMenuMotion({
      clock: hand,
      tokens: () => live.current.tokens,
      reduced: () => live.current.reduced,
      size,
      rows: () => DEMO_ROWS,
      paint: (frame) => glass.current && paintGlass(glass.current, frame, live.current.tokens),
      onOpenChange: noop,
    });
    motion.current = m;
    return () => {
      m.dispose();
      hand.dispose();
      motion.current = null;
    };
  }, [pull]);
  useMenuGesture(
    root,
    () => motion.current,
    () => {
      if (motion.current) clock.pause();
      return !!motion.current;
    },
  );

  return (
    <div ref={root} class="shell brand-stage" style={headerVars(tokens)}>
      <div class="brand-backdrop">
        <SampleWorkspace index={0} />
      </div>
      <GlassMenu
        glassRef={glass}
        id={`brand-menu-${entry.id}`}
        open
        items={rows}
        currentId={rows[0]!.id}
        onToggle={() => motion.current?.open()}
        onClose={() => motion.current?.close()}
        onPick={noop}
      />
    </div>
  );
}

function EchoDemo({ tokens, clock, reduced }: DemoProps) {
  const list = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState(rows[1]!.id);
  const [hand] = useState(() => createClock());
  const cancel = useRef(noop);
  useEffect(
    () => () => {
      cancel.current();
      hand.dispose();
    },
    [],
  );

  // The scrubbable pair of copies, driven by the preview clock.
  useLayoutEffect(() => {
    if (reduced) return cancel.current();
    const source = list.current?.querySelector<HTMLElement>(`[data-id="${picked}"] .holo-content`);
    if (!source || !layer.current) return;
    const copies = createEchoCopies(source, layer.current, tokens.echo);
    const paint = (t: number) => paintEcho(copies, t, tokens.echo);
    paint(clock.now());
    const stop = clock.subscribe(paint);
    return () => {
      stop();
      copies.forEach((c) => c.remove());
    };
  }, [tokens, reduced, picked, clock]);

  return (
    <div class="shell brand-stage">
      <div ref={list} class="brand-list">
        <HoloRows
          items={rows}
          currentId={picked}
          onPick={(id, content) => {
            setPicked(id);
            cancel.current();
            if (!reduced && layer.current) {
              cancel.current = emitEcho(content, layer.current, hand, tokens.echo);
            }
          }}
        />
      </div>
      <div ref={layer} class="echo-layer" aria-hidden="true" />
    </div>
  );
}

function BlurDemo({ tokens, clock, reduced, sim, entry }: DemoProps) {
  const work = useRef<HTMLDivElement>(null);
  const cover = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState({ swapped: false, showing: false });
  const end = entry.duration!(tokens, sim);

  useFrames(
    clock,
    false,
    end,
    (t) => {
      const frame = blurTimeline(t, sim.latency, tokens.loading);
      // reduced motion: the same states, switched instantly
      const f = reduced ? (frame.showing && !frame.swapped ? 1 : 0) : frame.f;
      if (work.current && cover.current) paintBlur(work.current, cover.current, f, tokens.loading);
      setPhase((p) =>
        p.swapped === frame.swapped && p.showing === frame.showing
          ? p
          : { swapped: frame.swapped, showing: frame.showing },
      );
    },
    [tokens, sim.latency, reduced],
  );

  const shown = rows[phase.swapped ? 1 : 0]!;
  const overlay = phase.showing && !(reduced && phase.swapped);
  return (
    <div class="shell brand-stage" style={headerVars(tokens)}>
      <div class="blur-through">
        <div ref={work} class="blur-work">
          <ToolHeader title={shown.name} level={2} />
          <div class="shell-main">
            <SampleWorkspace index={phase.swapped ? 1 : 0} />
          </div>
        </div>
        <div
          ref={cover}
          class="blur-overlay"
          data-status={phase.swapped ? 'resolving' : 'loading'}
          hidden={!overlay}
        >
          {overlay && (
            <LoadingPanel
              name={rows[1]!.name}
              status={phase.swapped ? 'resolving' : 'loading'}
              progress={null}
              failures={0}
              tokens={tokens}
              clock={clock}
              reduced={reduced}
              onCancel={() => clock.seek(0)}
              onRetry={noop}
            />
          )}
        </div>
      </div>
    </div>
  );
}

function LoaderDemo({ tokens, clock, reduced, sim }: DemoProps) {
  const [progress, setProgress] = useState<number | null>(null);
  useEffect(() => {
    const read = (t: number) => {
      const p = simulatedProgress(t, sim);
      setProgress(p === null ? null : Math.round(p * 100) / 100);
    };
    read(clock.now());
    return clock.subscribe(read);
  }, [clock, sim.latency, sim.progressMode]);

  return (
    <div class="brand-stage brand-center">
      <DualRingLoader
        progress={progress}
        tokens={tokens}
        clock={clock}
        reduced={reduced}
        label="Loading demo"
      />
      <p>{progress === null ? 'Unknown progress: no number' : 'Simulated progress'}</p>
    </div>
  );
}

export function Demo(props: DemoProps) {
  switch (props.entry.id) {
    case 'ContentEcho':
      return <EchoDemo {...props} />;
    case 'BlurThrough':
      return <BlurDemo {...props} />;
    case 'DualRingLoader':
      return <LoaderDemo {...props} />;
    default:
      return <MenuDemo key={props.entry.id} {...props} />;
  }
}
