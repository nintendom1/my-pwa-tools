import { useEffect } from 'preact/hooks';
import { Preview } from './ui/Preview';
import { Controls } from './ui/Controls';
import { dragActive, photos } from './state';
import { Toast } from './ui/Toast';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { useExternalDrop } from './ui/useExternalDrop';
import { useShortcuts } from './ui/useShortcuts';
import { restore, startAutosave } from './persist';
import './ui/collage.css';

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
      <h1>Photo Collage</h1>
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
