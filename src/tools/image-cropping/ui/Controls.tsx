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
  rects,
  notice,
  history,
} from '../state';
import { editPhoto, pickPhotos, redo, removePhoto, undo } from '../actions';
import { exportJpeg, downloadFile } from '../export/export';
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
  const sel = photos.value.find((p) => p.id === selected.value);
  const dpis = photos.value.map((p, i) => (rects.value[i] ? dpiOf(p, rects.value[i]!) : Infinity));
  const worst = dpis.length ? Math.min(...dpis) : Infinity;
  const worstLevel = Number.isFinite(worst) ? levelFor(worst) : 'ok';

  const doExport = async () => {
    busy.value = true;
    notice.value = '';
    try {
      downloadFile(await exportJpeg());
    } catch (e) {
      notice.value = `Export failed: ${(e as Error).message}`;
    } finally {
      busy.value = false;
    }
  };

  return (
    <section class="controls">
      <div class="row">
        <button class="btn primary" onClick={pickPhotos}>
          Add photos
        </button>
        <div class="seg">
          <button aria-label="Undo" disabled={!history.canUndo.value} onClick={undo}>
            ↶
          </button>
          <button aria-label="Redo" disabled={!history.canRedo.value} onClick={redo}>
            ↷
          </button>
        </div>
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
              editPhoto(sel.id, {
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
        </div>
      ) : (
        photos.value.length > 0 && (
          <small>Drag to reframe, pinch to zoom, hold to lift and move a photo.</small>
        )
      )}

      {worstLevel !== 'ok' && (
        <p class={`warning ${worstLevel}`}>
          {worstLevel === 'low'
            ? '⚠ Some photos will look blurry'
            : 'Some photos are slightly soft'}{' '}
          when printed (lowest {Math.round(worst)} dpi, 300 is ideal).
        </p>
      )}
      {notice.value && <p class="warning low">{notice.value}</p>}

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
