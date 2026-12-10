/** Branding: a catalog of the app's motion patterns, with tuning that stays in the preview. */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { createClock } from '../../motion/clock';
import { reducedMotion } from '../../motion/reducedMotion';
import { cloneTokens } from '../../motion/tokens';
import { catalog, type EntryId, type Simulation } from './catalog';
import { Demo } from './demos';
import { Inspector } from './Inspector';
import { Playground } from './Playground';
import './branding.css';

export default function Branding() {
  const [entryId, setEntryId] = useState<EntryId>('GlassMorph');
  const [tokens, setTokens] = useState(() => cloneTokens());
  const [sim, setSim] = useState<Simulation>({ latency: 2500, progressMode: 'unknown' });
  const [dark, setDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches);
  const [forceReduced, setForceReduced] = useState(false);
  const [compare, setCompare] = useState(false);
  const [loop, setLoop] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [paused, setPaused] = useState(false);
  const [sheet, setSheet] = useState(false);
  const scrubber = useRef<HTMLInputElement>(null);
  const sheetButton = useRef<HTMLButtonElement>(null);

  const entry = catalog.find((e) => e.id === entryId)!;
  const duration = entry.duration?.(tokens, sim) ?? null;
  // A preview may add reduced motion, never remove what the app or system asked for.
  const reduced = forceReduced || reducedMotion.value;

  const clock = useMemo(() => createClock(), []);
  useEffect(() => () => clock.dispose(), []);
  useEffect(() => clock.setSpeed(speed), [speed]);
  useEffect(() => clock.setRange(duration, loop && !reduced), [duration, loop, reduced]);

  const replay = () => {
    setPaused(false);
    clock.seek(0);
    clock.resume();
  };
  useEffect(replay, [entryId]);
  // Show a parameter change straight away, unless the timeline is paused for inspection.
  useEffect(() => {
    if (!clock.isPaused()) clock.seek(0);
  }, [tokens]);

  useEffect(
    () =>
      clock.subscribe((t) => {
        if (scrubber.current) scrubber.current.value = String(Math.round(t));
        setPaused(clock.isPaused());
      }),
    [],
  );

  const preview = (forced: boolean, label?: string) => (
    <figure class="brand-canvas" data-theme={dark ? 'dark' : 'light'} data-gesture="capture">
      {label && <figcaption>{label}</figcaption>}
      <Demo entry={entry} tokens={tokens} clock={clock} reduced={forced} sim={sim} />
    </figure>
  );

  return (
    <div class="brand">
      <nav class="brand-catalog" aria-label="Motion catalog">
        {catalog.map((e) => (
          <button
            key={e.id}
            type="button"
            class="brand-button"
            aria-pressed={e.id === entryId}
            onClick={() => setEntryId(e.id)}
          >
            {e.title}
          </button>
        ))}
      </nav>

      <section class="brand-main" aria-label={entry.title}>
        <h2>{entry.title}</h2>
        <p>{entry.description}</p>
        <p class="brand-muted">Use for: {entry.usage}</p>

        <div class="brand-toolbar">
          {duration !== null && (
            <>
              <button type="button" class="brand-button primary" onClick={replay}>
                Replay
              </button>
              <button
                type="button"
                class="brand-button"
                onClick={() => {
                  if (clock.isPaused()) clock.resume();
                  else clock.pause();
                  setPaused(clock.isPaused());
                }}
              >
                {paused ? 'Resume' : 'Pause'}
              </button>
              <label>
                <input
                  type="checkbox"
                  checked={loop && !reduced}
                  disabled={reduced}
                  onChange={(e) => {
                    setLoop(e.currentTarget.checked);
                    if (e.currentTarget.checked) replay();
                  }}
                />{' '}
                Loop
              </label>
            </>
          )}
          <select
            aria-label="Playback speed"
            value={speed}
            onChange={(e) => setSpeed(Number(e.currentTarget.value))}
          >
            <option value={1}>1× speed</option>
            <option value={0.5}>0.5×</option>
            <option value={0.25}>0.25×</option>
          </select>
          <label>
            <input
              type="checkbox"
              checked={dark}
              onChange={(e) => setDark(e.currentTarget.checked)}
            />{' '}
            Dark
          </label>
          <label>
            <input
              type="checkbox"
              checked={reduced}
              disabled={reducedMotion.value}
              onChange={(e) => setForceReduced(e.currentTarget.checked)}
            />{' '}
            Reduced motion
          </label>
          {duration !== null && (
            <label>
              <input
                type="checkbox"
                checked={compare}
                onChange={(e) => setCompare(e.currentTarget.checked)}
              />{' '}
              Compare reduced
            </label>
          )}
          <button
            ref={sheetButton}
            type="button"
            class="brand-button brand-sheet-only"
            aria-expanded={sheet}
            aria-controls="brand-inspector"
            onClick={() => setSheet(!sheet)}
          >
            Parameters
          </button>
        </div>

        {duration !== null && (
          <label class="brand-scrub" data-gesture="capture">
            <span>Timeline ({Math.round(duration)} ms)</span>
            <input
              ref={scrubber}
              type="range"
              min={0}
              max={Math.round(duration)}
              step={1}
              onInput={(e) => {
                clock.pause();
                setPaused(true);
                // stop just short of the end so a looping clock doesn't wrap to 0
                clock.seek(Math.min(Number(e.currentTarget.value), duration - 0.01));
              }}
            />
          </label>
        )}

        {entry.id === 'Playground' ? (
          <div class="brand-canvas" data-theme={dark ? 'dark' : 'light'} data-gesture="capture">
            <Playground tokens={tokens} reduced={reduced} sim={sim} speed={speed} />
          </div>
        ) : (
          <div class="brand-previews">
            {preview(reduced, compare ? 'Current' : undefined)}
            {compare && preview(true, 'Reduced motion')}
          </div>
        )}
      </section>

      <Inspector
        entry={entry}
        tokens={tokens}
        sim={sim}
        open={sheet}
        onTokens={setTokens}
        onSim={setSim}
        onClose={() => {
          setSheet(false);
          sheetButton.current?.focus();
        }}
      />
    </div>
  );
}
