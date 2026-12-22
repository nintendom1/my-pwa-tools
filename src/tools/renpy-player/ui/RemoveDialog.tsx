import { useEffect, useRef } from 'preact/hooks';
import type { GameRecord } from '../types';
import { formatSize } from './Library';

interface Props {
  game: GameRecord | null;
  onCancel: () => void;
  onRemove: (game: GameRecord, saves: boolean) => void;
}

/** Native <dialog> (focus trap, Esc). Cancel has the default focus; the box is unticked. */
export function RemoveDialog({ game, onCancel, onRemove }: Props) {
  const dlg = useRef<HTMLDialogElement>(null);
  const check = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const d = dlg.current;
    if (!d) return;
    if (game && !d.open) d.showModal();
    if (!game && d.open) d.close();
  }, [game]);

  // Always mounted: closing through close() keeps the browser's Esc handling in step.
  return (
    <dialog
      ref={dlg}
      class="rp-dialog"
      aria-labelledby="rp-rm-title"
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
      onClick={(e) => {
        if (e.target === dlg.current) onCancel(); // backdrop
      }}
    >
      {game && (
        <>
          <h2 id="rp-rm-title">Remove "{game.title ?? game.name}" from this app?</h2>
          <p>
            This removes the copy of the game that this app stored on your device (about{' '}
            {formatSize(game.size)}). The .zip file you imported it from is not touched; you can
            import it again any time.
          </p>
          <label class="rp-dialog-check">
            <input key={game.id} ref={check} type="checkbox" />
            <span>
              Also delete saves for this game
              <small>
                Leave unticked to keep them. They are found again if you import the same game.
              </small>
            </span>
          </label>
          <div class="rp-dialog-actions">
            <button autofocus onClick={onCancel}>
              Cancel
            </button>
            <button
              class="rp-danger"
              onClick={() => onRemove(game, check.current?.checked ?? false)}
            >
              Remove
            </button>
          </div>
        </>
      )}
    </dialog>
  );
}
