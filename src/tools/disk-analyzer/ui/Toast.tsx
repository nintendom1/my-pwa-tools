import { toast } from '../state';

export function Toast() {
  const t = toast.value;
  if (!t) return null;
  return (
    <div class="d-toast" role="status" aria-live="polite">
      <span>{t.message}</span>
      {t.actionLabel && (
        <button
          onClick={() => {
            t.run?.();
            toast.value = null;
          }}
        >
          {t.actionLabel}
        </button>
      )}
    </div>
  );
}
