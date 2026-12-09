import { useEffect } from 'preact/hooks';
import { indexAtPoint } from '../layout/hit';
import { intakeFiles, replacePhoto } from '../actions';
import { isImageFile } from '../images';
import { inTextField } from './dom';
import { dragActive, dropTarget, geometry, notice, photos, rects } from '../state';

const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files');

function slotAt(x: number, y: number): number {
  const el = geometry.el;
  if (!el || !geometry.scale) return -1;
  const b = el.getBoundingClientRect();
  return indexAtPoint(rects.value, (x - b.left) / geometry.scale, (y - b.top) / geometry.scale);
}

/** Drop photos from outside the browser (anywhere appends; one file on a filled slot replaces it), and paste. */
export function useExternalDrop(): void {
  useEffect(() => {
    let depth = 0;
    const end = () => {
      depth = 0;
      dragActive.value = false;
      dropTarget.value = -1;
    };
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth++;
      dragActive.value = true;
    };
    const over = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault(); // required, or the browser navigates to the dropped file
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      const single = (e.dataTransfer?.items.length ?? 0) === 1;
      const idx = single ? slotAt(e.clientX, e.clientY) : -1;
      const t = idx >= 0 && idx < photos.value.length ? idx : -1;
      if (dropTarget.value !== t) dropTarget.value = t;
    };
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (!depth) end();
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      const idx = dropTarget.value;
      end();
      const files = Array.from(e.dataTransfer?.files ?? []).filter(isImageFile);
      if (!files.length) {
        notice.value = 'No images found in what you dropped.';
        return;
      }
      const target = files.length === 1 && idx >= 0 ? photos.value[idx] : undefined;
      if (target && files[0]) void replacePhoto(target.id, files[0]);
      else void intakeFiles(files);
    };
    const paste = (e: ClipboardEvent) => {
      if (inTextField(e.target)) return;
      const files = Array.from(e.clipboardData?.files ?? []).filter(isImageFile);
      if (!files.length) return;
      e.preventDefault();
      void intakeFiles(files);
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    window.addEventListener('paste', paste);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragover', over);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
      window.removeEventListener('paste', paste);
    };
  }, []);
}
