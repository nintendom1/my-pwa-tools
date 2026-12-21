import { useEffect } from 'preact/hooks';
import { Preview } from './ui/Preview';
import { Controls } from './ui/Controls';
import {
  DEFAULTS,
  borderColor,
  colsOverride,
  cutMarks,
  dragActive,
  gutterIn,
  history,
  landscape,
  marginIn,
  photos,
  previewTick,
  previews,
  rowsOverride,
  selected,
  sheetKind,
  unitMm,
} from './state';
import { Toast } from './ui/Toast';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { useExternalDrop } from './ui/useExternalDrop';
import { useShortcuts } from './ui/useShortcuts';
import { forgetPersisted, restore, startAutosave } from './persist';
import './ui/collage.css';

/**
 * Called after this tool's stored data was cleared from Settings: reset the in-memory collage
 * so the next visit starts empty and autosave does not write the old photos back.
 */
export async function resetState(): Promise<void> {
  forgetPersisted();
  for (const bitmap of previews.values()) bitmap.close();
  previews.clear();
  photos.value = [];
  history.clear();
  selected.value = null;
  sheetKind.value = DEFAULTS.sheetKind;
  landscape.value = DEFAULTS.landscape;
  rowsOverride.value = DEFAULTS.rows;
  colsOverride.value = DEFAULTS.cols;
  gutterIn.value = DEFAULTS.gutterIn;
  marginIn.value = DEFAULTS.marginIn;
  borderColor.value = DEFAULTS.borderColor;
  cutMarks.value = DEFAULTS.cutMarks;
  unitMm.value = DEFAULTS.unitMm;
  previewTick.value++;
}

export default function ImageCropping() {
  useExternalDrop();
  useShortcuts();
  useEffect(() => {
    let stop: (() => void) | undefined;
    let cancelled = false;
    void restore().then(() => {
      if (!cancelled) stop = startAutosave();
    });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, []);

  return (
    <div class="collage">
      {photos.value.length === 0 && (
        <p class="empty">
          Add photos to lay them out on a 4x6 or 8x10 print sheet: tap +, drop files here, or paste.
        </p>
      )}
      <Preview />
      <Controls />
      {dragActive.value && <div class="drop-overlay">Drop photos to add</div>}
      <Toast />
      <ConfirmDialog />
    </div>
  );
}
