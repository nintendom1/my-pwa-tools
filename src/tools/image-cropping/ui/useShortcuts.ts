import { useEffect } from 'preact/hooks';
import { isFor, usePane } from '../../../shell/panes';
import { redo, removePhoto, undo } from '../actions';
import { selected } from '../state';
import { inTextField } from './dom';

/** Ctrl/Cmd+Z, Ctrl+Shift+Z / Ctrl+Y, and Delete for the selected photo. */
export function useShortcuts(): void {
  const pane = usePane();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (inTextField(e.target) || !isFor(pane, e)) return;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (mod && k === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (mod && k === 'y') {
        e.preventDefault();
        redo();
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selected.value) {
        e.preventDefault();
        removePhoto(selected.value);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
