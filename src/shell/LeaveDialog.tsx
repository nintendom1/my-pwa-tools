import { useEffect, useRef } from 'preact/hooks';
import { leaveRequest } from './leaveGuard';

/** Shell-level "Leave the game?" modal, driven by `confirmLeave()`. Native <dialog> traps focus. */
export function LeaveDialog() {
  const req = leaveRequest.value;
  const dlg = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = dlg.current;
    if (req && d && !d.open) d.showModal();
  }, [req]);

  if (!req) return null;
  const answer = (leave: boolean) => {
    const r = leaveRequest.peek();
    if (r) r.resolve(leave);
  };
  return (
    <dialog
      ref={dlg}
      class="leave"
      aria-labelledby="leave-title"
      onCancel={(e) => {
        e.preventDefault();
        answer(false);
      }}
      onClick={(e) => {
        if (e.target === dlg.current) answer(false); // backdrop
      }}
    >
      <h2 id="leave-title">Leave the game?</h2>
      <p>
        {req.message ??
          'Progress since your last save will be lost. Saves you already made are kept.'}
      </p>
      <div class="leave-actions">
        <button autofocus onClick={() => answer(false)}>
          Stay
        </button>
        <button class="leave-danger" onClick={() => answer(true)}>
          Leave game
        </button>
      </div>
    </dialog>
  );
}
