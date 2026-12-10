import { useEffect, useRef, useState } from 'preact/hooks';
import { StickyNote } from 'lucide-preact';
import { setNote } from '../actions';
import { noteOf } from '../state';

/** A compact notes icon that opens a small editable popover (no permanent textboxes). */
export function NoteButton({ k, name }: { k: string; name: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const has = !!noteOf(k);
  const pop = useRef<HTMLSpanElement>(null);
  const [pos, setPos] = useState<{ top?: string; bottom?: string; right?: string }>({});
  const show = () => {
    const r = ref.current!.getBoundingClientRect();
    const right = `${Math.max(8, window.innerWidth - r.right)}px`;
    const below = window.innerHeight - r.bottom > 160;
    setPos(
      below
        ? { top: `${r.bottom + 4}px`, right }
        : { bottom: `${window.innerHeight - r.top + 4}px`, right },
    );
    setOpen(true);
  };
  const close = () => {
    if (area.current) setNote(k, area.current.value);
    setOpen(false);
  };
  useEffect(() => {
    if (!open) return;
    // Top layer: no scroll area or CSS containment can clip or offset the popover.
    pop.current?.showPopover?.();
    area.current?.focus();
    const out = (e: Event) => !ref.current?.contains(e.target as Node) && close();
    document.addEventListener('pointerdown', out);
    return () => document.removeEventListener('pointerdown', out);
  }, [open]);
  return (
    <span class="info" ref={ref} onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        class={`icon-btn small ${has ? 'has-note' : ''}`}
        aria-label={has ? `Edit note for ${name}` : `Add note to ${name}`}
        aria-expanded={open}
        onClick={() => (open ? close() : show())}
      >
        <StickyNote size={15} fill={has ? 'currentColor' : 'none'} />
      </button>
      {open && (
        <span
          ref={pop}
          popover="manual"
          class="popover note-pop"
          style={pos}
          role="dialog"
          aria-label="Note"
        >
          <textarea
            ref={area}
            rows={3}
            placeholder="Private note…"
            value={noteOf(k)}
            onKeyDown={(e) => e.key === 'Escape' && close()}
          />
          <button class="btn small" onClick={close}>
            Done
          </button>
        </span>
      )}
    </span>
  );
}
