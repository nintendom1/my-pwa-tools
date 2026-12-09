import { useSignal } from '@preact/signals';
import {
  photos,
  sheetKind,
  landscape,
  rowsOverride,
  colsOverride,
  grid,
  gutterIn,
  marginIn,
  borderColor,
  cutMarks,
  unitMm,
  selected,
  updatePhoto,
  removePhoto,
  rects,
} from '../state';
import { addFiles } from '../images';
import { exportJpeg, saveFile } from '../export/export';
import { levelFor } from '../quality/dpi';
import { dpiOf } from './Preview';

const disp = (inches: number) => (unitMm.value ? inches * 25.4 : inches);
const fmt = (inches: number) =>
  unitMm.value ? `${(inches * 25.4).toFixed(1)} mm` : `${inches.toFixed(2)} in`;

function Slider({ label, sig }: { label: string; sig: typeof gutterIn }) {
  const mm = unitMm.value;
  return (
    <label class="row" data-gesture="capture">
      <span>{label}</span>
      <input
        type="range"
        min={0}
        max={mm ? 12 : 0.5}
        step={mm ? 0.5 : 0.01}
        value={disp(sig.value)}
        onInput={(e) => (sig.value = mm ? +e.currentTarget.value / 25.4 : +e.currentTarget.value)}
      />
      <output>{fmt(sig.value)}</output>
    </label>
  );
}

function Stepper({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
}) {
  return (
    <div class="row">
      <span>{label}</span>
      <button onClick={() => onChange(Math.max(1, value - 1))}>−</button>
      <output>{value}</output>
      <button onClick={() => onChange(Math.min(8, value + 1))}>+</button>
    </div>
  );
}

export function Controls() {
  const busy = useSignal(false);
  const note = useSignal('');
  const sel = photos.value.find((p) => p.id === selected.value);
  const dpis = photos.value.map((p, i) => (rects.value[i] ? dpiOf(p, rects.value[i]!) : Infinity));
  const worst = dpis.length ? Math.min(...dpis) : Infinity;
  const worstLevel = Number.isFinite(worst) ? levelFor(worst) : 'ok';

  const onPick = async (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    if (!input.files?.length) return;
    const failed = await addFiles(input.files);
    note.value = failed ? `${failed} file(s) could not be read (try JPEG/PNG).` : '';
    input.value = '';
  };

  const doExport = async () => {
    busy.value = true;
    note.value = '';
    try {
      await saveFile(await exportJpeg());
    } catch (e) {
      note.value = `Export failed: ${(e as Error).message}`;
    } finally {
      busy.value = false;
    }
  };

  return (
    <section class="controls">
      <div class="row">
        <label class="btn primary">
          Add photos
          <input type="file" accept="image/*" multiple hidden onChange={onPick} />
        </label>
        <div class="seg">
          {(['4x6', '8x10'] as const).map((k) => (
            <button
              key={k}
              aria-pressed={sheetKind.value === k}
              onClick={() => (sheetKind.value = k)}
            >
              {k}
            </button>
          ))}
          <button
            aria-pressed={landscape.value}
            onClick={() => (landscape.value = !landscape.value)}
          >
            ⟳ {landscape.value ? 'Landscape' : 'Portrait'}
          </button>
        </div>
      </div>

      <Stepper label="Rows" value={grid.value.rows} onChange={(v) => (rowsOverride.value = v)} />
      <Stepper label="Columns" value={grid.value.cols} onChange={(v) => (colsOverride.value = v)} />
      {(rowsOverride.value || colsOverride.value) && (
        <button
          class="link"
          onClick={() => ((rowsOverride.value = null), (colsOverride.value = null))}
        >
          Reset grid to auto
        </button>
      )}

      <Slider label="Gutter" sig={gutterIn} />
      <Slider label="Margin" sig={marginIn} />
      <div class="row">
        <label>
          Border color{' '}
          <input
            type="color"
            value={borderColor.value}
            onInput={(e) => (borderColor.value = e.currentTarget.value)}
          />
        </label>
        <label>
          <input
            type="checkbox"
            checked={cutMarks.value}
            onChange={(e) => (cutMarks.value = e.currentTarget.checked)}
          />{' '}
          Cut lines
        </label>
        <label>
          <input
            type="checkbox"
            checked={unitMm.value}
            onChange={(e) => (unitMm.value = e.currentTarget.checked)}
          />{' '}
          mm
        </label>
      </div>

      {sel ? (
        <div class="row">
          <span>Selected photo</span>
          <button
            onClick={() =>
              updatePhoto(sel.id, {
                placement: {
                  ...sel.placement,
                  mode: sel.placement.mode === 'fill' ? 'fit' : 'fill',
                },
              })
            }
          >
            {sel.placement.mode === 'fill' ? 'Fill → Fit' : 'Fit → Fill'}
          </button>
          <button onClick={() => removePhoto(sel.id)}>Remove</button>
          <small>Tap another cell to swap.</small>
        </div>
      ) : (
        photos.value.length > 1 && <small>Tap a photo to select it; drag/pinch to reframe.</small>
      )}

      {worstLevel !== 'ok' && (
        <p class={`warning ${worstLevel}`}>
          {worstLevel === 'low'
            ? '⚠ Some photos will look blurry'
            : 'Some photos are slightly soft'}{' '}
          when printed (lowest {Math.round(worst)} dpi, 300 is ideal).
        </p>
      )}
      {note.value && <p class="warning low">{note.value}</p>}

      <button
        class="btn primary big"
        disabled={!photos.value.length || busy.value}
        onClick={doExport}
      >
        {busy.value ? 'Rendering…' : `Save ${sheetKind.value} JPEG (300 dpi)`}
      </button>
    </section>
  );
}
