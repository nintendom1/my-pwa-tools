import { useEffect, useRef } from 'preact/hooks';
import { confirmRequest } from '../state';

/** Modal confirm driven by `askConfirm()`. Uses the native <dialog> for focus trap and Esc. */
export function ConfirmDialog() {
  const req = confirmRequest.value;
  const dlg = useRef<HTMLDialogElement>(null);
  const check = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const d = dlg.current;
    if (!d) return;
    if (req && !d.open) d.showModal();
    if (!req && d.open) d.close();
  }, [req]);

  const finish = (ok: boolean) => {
    const r = confirmRequest.value;
    if (!r) return;
    confirmRequest.value = null;
    r.resolve({ ok, checked: check.current?.checked ?? false });
  };

  if (!req) return null;
  return (
    <dialog
      ref={dlg}
      class="confirm"
      onCancel={(e) => {
        e.preventDefault();
        finish(false);
      }}
      onClick={(e) => {
        if (e.target === dlg.current) finish(false); // backdrop
      }}
    >
      <h2>{req.title}</h2>
      <p>{req.body}</p>
      {req.checkbox && (
        <label class="confirm-check">
          <input ref={check} type="checkbox" /> {req.checkbox.label}
        </label>
      )}
      <div class="confirm-actions">
        <button onClick={() => finish(false)}>Cancel</button>
        <button class="primary" autofocus onClick={() => finish(true)}>
          {req.confirmLabel}
        </button>
      </div>
    </dialog>
  );
}
