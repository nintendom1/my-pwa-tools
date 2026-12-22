import { useEffect } from 'preact/hooks';
import { isFor, usePane } from '../../../shell/panes';
import { indexAtPoint } from '../layout/hit';
import { askConfirm, intakeFiles, replacePhoto } from '../actions';
import { dropAction } from '../layout/drop';
import { isImageFile } from '../images';
import { inTextField, refreshHover } from './dom';
import { dragActive, dropTarget, geometry, hovered, notice, photos, rects } from '../state';

const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files');

function slotAt(x: number, y: number): number {
  const el = geometry.el;
  if (!el || !geometry.scale) return -1;
  const b = el.getBoundingClientRect();
  return indexAtPoint(rects.value, (x - b.left) / geometry.scale, (y - b.top) / geometry.scale);
}

const SKIP_KEY = 'image-cropping/skip-replace-confirm';
const skipConfirm = () => {
  try {
    return localStorage.getItem(SKIP_KEY) === '1';
  } catch {
    return false;
  }
};

/**
 * Drop photos from outside the browser, and paste. Files fill the next free slot; only when the
 * grid is full does a single file dropped on a photo replace it (after a confirmation).
 */
export function useExternalDrop(): void {
  const pane = usePane();
  useEffect(() => {
    let depth = 0;
    const end = () => {
      depth = 0;
      dragActive.value = false;
      dropTarget.value = -1;
    };
    const enter = (e: DragEvent) => {
      if (!hasFiles(e) || !isFor(pane, e)) return;
      e.preventDefault();
      depth++;
      dragActive.value = true;
    };
    const over = (e: DragEvent) => {
      if (!hasFiles(e) || !isFor(pane, e)) return;
      e.preventDefault(); // required, or the browser navigates to the dropped file
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      const single = (e.dataTransfer?.items.length ?? 0) === 1;
      const idx = single ? slotAt(e.clientX, e.clientY) : -1;
      const full = photos.value.length >= rects.value.length;
      const t = full && idx >= 0 && idx < photos.value.length ? idx : -1;
      if (dropTarget.value !== t) dropTarget.value = t;
    };
    const leave = (e: DragEvent) => {
      if (!hasFiles(e) || !isFor(pane, e)) return;
      depth = Math.max(0, depth - 1);
      if (!depth) end();
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e) || !isFor(pane, e)) return;
      e.preventDefault();
      const idx = dropTarget.value;
      end();
      refreshHover(e.clientX, e.clientY, (id) => (hovered.value = id));
      const files = Array.from(e.dataTransfer?.files ?? []).filter(isImageFile);
      if (!files.length) {
        notice.value = 'No images found in what you dropped.';
        return;
      }
      const action = dropAction(photos.value.length, rects.value.length, files.length, idx);
      const target = action.kind === 'replace' ? photos.value[action.index] : undefined;
      const file = files[0];
      if (!target || !file) {
        void intakeFiles(files);
        return;
      }
      if (skipConfirm()) {
        void replacePhoto(target.id, file);
        return;
      }
      void askConfirm({
        title: 'Replace this photo?',
        body: 'Every slot is full, so the dropped photo will replace the one it landed on. You can undo this.',
        confirmLabel: 'Replace',
        checkbox: { label: "Don't show this again" },
      }).then(({ ok, checked }) => {
        if (!ok) return;
        if (checked) {
          try {
            localStorage.setItem(SKIP_KEY, '1');
          } catch {
            /* storage unavailable */
          }
        }
        void replacePhoto(target.id, file);
      });
    };
    const paste = (e: ClipboardEvent) => {
      if (inTextField(e.target) || !isFor(pane, e)) return;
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
