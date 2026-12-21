import { useEffect, useRef, useState } from 'preact/hooks';
import { fieldSpecs, getField, setField, type MotionTokens } from '../../motion/tokens';
import type { Entry, ProgressMode, Simulation } from './catalog';
import {
  applyPreset,
  exportJson,
  importJson,
  loadPresets,
  storePresets,
  toPreset,
} from './presets';

export function Inspector({
  entry,
  tokens,
  sim,
  open,
  onTokens,
  onSim,
  onClose,
}: {
  entry: Entry;
  tokens: MotionTokens;
  sim: Simulation;
  /** only matters on narrow screens, where this is a bottom sheet */
  open: boolean;
  onTokens: (t: MotionTokens) => void;
  onSim: (s: Simulation) => void;
  onClose: () => void;
}) {
  const [presets, setPresets] = useState(loadPresets);
  const [name, setName] = useState('');
  const [message, setMessage] = useState('');
  const closeButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (open) closeButton.current?.focus();
  }, [open]);

  const store = (next: typeof presets, done: string) => {
    setPresets(next);
    setMessage(storePresets(next) ? done : 'Storage is unavailable: kept for this visit only.');
  };

  const download = () => {
    const url = URL.createObjectURL(new Blob([exportJson(tokens)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'motion-preview-parameters.json';
    a.click();
    URL.revokeObjectURL(url);
    setMessage('Exported.');
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(exportJson(tokens));
      setMessage('Copied JSON.');
    } catch {
      setMessage('Copy is not available here. Use Export instead.');
    }
  };

  const importFile = async (file: File | undefined) => {
    if (!file) return;
    const preset = importJson(await file.text());
    if (preset) onTokens(applyPreset(preset));
    setMessage(preset ? 'Imported into the preview.' : 'That file is not a motion preview export.');
  };

  return (
    <aside
      id="brand-inspector"
      class={`brand-inspector${open ? ' open' : ''}`}
      aria-label="Parameters"
      data-gesture="capture"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <div class="brand-inspector-head">
        <h2>Parameters</h2>
        <button
          ref={closeButton}
          type="button"
          class="brand-button brand-sheet-only"
          onClick={onClose}
        >
          Close
        </button>
      </div>
      <p class="brand-muted">Changes apply to these previews only.</p>

      {entry.fields.map((key) => {
        const spec = fieldSpecs[key];
        const value = getField(tokens, key);
        return (
          <label key={key} class="brand-param">
            <span>{spec.label}</span>
            <output>
              {Math.round(value * 100) / 100}
              {spec.unit}
            </output>
            <input
              type="range"
              aria-label={spec.label}
              min={spec.min}
              max={spec.max}
              step={spec.step}
              value={value}
              onInput={(e) => onTokens(setField(tokens, key, Number(e.currentTarget.value)))}
            />
          </label>
        );
      })}

      {entry.simulation?.includes('latency') && (
        <label class="brand-param">
          <span>Simulated load time</span>
          <output>{sim.latency}ms</output>
          <input
            type="range"
            aria-label="Simulated load time"
            min={50}
            max={8000}
            step={50}
            value={sim.latency}
            onInput={(e) => onSim({ ...sim, latency: Number(e.currentTarget.value) })}
          />
        </label>
      )}
      {entry.simulation?.includes('progressMode') && (
        <label class="brand-param">
          <span>Progress</span>
          <select
            value={sim.progressMode}
            onChange={(e) => onSim({ ...sim, progressMode: e.currentTarget.value as ProgressMode })}
          >
            <option value="unknown">Unknown</option>
            <option value="measured">Measured (simulated)</option>
            <option value="adaptive">Unknown, then measured</option>
          </select>
        </label>
      )}

      <div class="brand-actions">
        <button type="button" class="brand-button" onClick={() => onTokens(applyPreset({}))}>
          Restore defaults
        </button>
        <button type="button" class="brand-button" onClick={() => void copy()}>
          Copy JSON
        </button>
        <button type="button" class="brand-button" onClick={download}>
          Export JSON
        </button>
        <label class="brand-button brand-file">
          Import JSON
          <input
            type="file"
            accept="application/json,.json"
            class="sr-only"
            onChange={(e) => {
              void importFile(e.currentTarget.files?.[0]);
              e.currentTarget.value = '';
            }}
          />
        </label>
      </div>

      <h3>Presets</h3>
      <form
        class="brand-actions"
        onSubmit={(e) => {
          e.preventDefault();
          const key = name.trim();
          if (!key) return setMessage('Give the preset a name.');
          store({ ...presets, [key]: toPreset(tokens) }, `Saved "${key}".`);
          setName('');
        }}
      >
        <input
          type="text"
          aria-label="Preset name"
          placeholder="Preset name"
          maxLength={40}
          value={name}
          onInput={(e) => setName(e.currentTarget.value)}
        />
        <button type="submit" class="brand-button">
          Save
        </button>
      </form>
      <ul class="brand-presets">
        {Object.entries(presets).map(([key, preset]) => (
          <li key={key}>
            <span>{key}</span>
            <button
              type="button"
              class="brand-button"
              aria-label={`Load preset ${key}`}
              onClick={() => {
                onTokens(applyPreset(preset));
                setMessage(`Loaded "${key}".`);
              }}
            >
              Load
            </button>
            <button
              type="button"
              class="brand-button"
              aria-label={`Delete preset ${key}`}
              onClick={() => {
                const next = { ...presets };
                delete next[key];
                store(next, `Deleted "${key}".`);
              }}
            >
              Delete
            </button>
          </li>
        ))}
      </ul>
      <p role="status" class="brand-muted">
        {message}
      </p>
    </aside>
  );
}
