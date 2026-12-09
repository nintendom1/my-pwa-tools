import { useEffect } from 'preact/hooks';
import { Preview } from './ui/Preview';
import { Controls } from './ui/Controls';
import { photos } from './state';
import { restore, startAutosave } from './persist';
import './ui/collage.css';

export default function ImageCropping() {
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
        <p class="empty">Add photos to lay them out on a 4x6 or 8x10 print sheet.</p>
      )}
      <Preview />
      <Controls />
    </div>
  );
}
