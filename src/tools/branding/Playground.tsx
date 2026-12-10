/** The production shell, fed with simulated tools, latency, progress and failures. */
import type { ComponentType } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { createClock } from '../../motion/clock';
import type { MotionTokens } from '../../motion/tokens';
import { MotionShell } from '../../shell/MotionShell';
import { createNavigator } from '../../shell/navigation';
import { simulatedProgress, type Simulation } from './catalog';
import { SampleWorkspace, simulatedTools } from './samples';

const settingsItem = { id: 'settings', name: 'Settings', icon: '⚙️' };
const VIEWPORTS = [
  { width: 390, label: 'Mobile · 390' },
  { width: 768, label: 'Tablet · 768' },
  { width: 1100, label: 'Desktop · 1100' },
];

function fakeWorkspace(id: string): ComponentType {
  const index = simulatedTools.findIndex((t) => t.id === id);
  return () => <SampleWorkspace index={index < 0 ? simulatedTools.length : index} />;
}

export function Playground({
  tokens,
  reduced,
  sim,
  speed,
}: {
  tokens: MotionTokens;
  reduced: boolean;
  sim: Simulation;
  speed: number;
}) {
  const [width, setWidth] = useState(390);
  const [pinned, setPinned] = useState(true);
  const [failNext, setFailNext] = useState(false);
  const live = useRef({ tokens, sim, failNext });
  live.current = { tokens, sim, failNext };

  const clock = useMemo(() => createClock(), []);
  const nav = useMemo(
    () =>
      createNavigator<ComponentType>({
        delayMs: () => live.current.tokens.loading.delayMs,
        load: (id, { signal, onProgress }) =>
          new Promise((resolve, reject) => {
            const { sim, failNext: fail } = live.current;
            if (fail) setFailNext(false);
            const start = Date.now();
            const tick = setInterval(() => {
              const p = simulatedProgress(Date.now() - start, sim);
              if (p !== null) onProgress(p);
            }, 100);
            const done = setTimeout(() => {
              clearInterval(tick);
              if (fail) reject(new Error('Simulated failure'));
              else resolve(fakeWorkspace(id));
            }, sim.latency);
            signal.addEventListener('abort', () => {
              clearInterval(tick);
              clearTimeout(done);
              reject(new DOMException('Cancelled', 'AbortError'));
            });
          }),
      }),
    [],
  );

  useEffect(() => {
    nav.request(simulatedTools[0]!.id);
    return () => {
      nav.dispose();
      clock.dispose();
    };
  }, []);
  useEffect(() => clock.setSpeed(speed), [speed]);

  const canPin = width >= tokens.desktop.existingBreakpointPx;
  const rapid = () => {
    const others = simulatedTools.filter((t) => t.id !== nav.state.peek().current?.id);
    others.slice(0, 3).forEach((t) => nav.request(t.id));
  };

  return (
    <div>
      <div class="brand-toolbar">
        <select
          aria-label="Viewport"
          value={width}
          onChange={(e) => setWidth(Number(e.currentTarget.value))}
        >
          {VIEWPORTS.map((v) => (
            <option key={v.width} value={v.width}>
              {v.label}
            </option>
          ))}
        </select>
        <label>
          <input
            type="checkbox"
            checked={failNext}
            onChange={(e) => setFailNext(e.currentTarget.checked)}
          />{' '}
          Fail next load
        </label>
        <button type="button" class="brand-button" onClick={nav.clearCache}>
          Clear cache
        </button>
        <button type="button" class="brand-button" onClick={rapid}>
          Rapid switch
        </button>
      </div>
      <p class="brand-muted">
        Loading and percentages here are simulated. A tool is slow the first time, then cached.
      </p>
      <div class="brand-viewport">
        <div style={{ width: `${width}px`, height: '560px' }}>
          <MotionShell
            preview
            appName="Playground"
            items={simulatedTools}
            footer={[settingsItem]}
            nav={nav}
            onSelect={nav.request}
            onCancel={nav.cancel}
            tokens={tokens}
            clock={clock}
            reduced={reduced}
            canPin={canPin}
            pinned={canPin && pinned}
            onPinChange={setPinned}
          />
        </div>
      </div>
    </div>
  );
}
