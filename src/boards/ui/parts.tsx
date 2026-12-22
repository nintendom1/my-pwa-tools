/** Small pieces shared by the board, the card panel and the board settings. */
import type { ComponentChildren } from 'preact';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { isSplit } from '../../shell/panes';
import { holdUpdate } from '../../shell/sw';
import type { Author, LabelColor } from '../model/types';
import { refused, save as saveBoards } from '../store';

const ICONS = {
  filter: 'M3 5h14M6 10h8M8.5 15h3',
  more: 'M4 10h.01M10 10h.01M16 10h.01',
  close: 'M5 5l10 10M15 5L5 15',
  plus: 'M10 4v12M4 10h12',
  top: 'M5 4h10M10 16V8M6 12l4-4 4 4',
  up: 'M5 12l5-5 5 5',
  left: 'M12 5l-5 5 5 5',
  right: 'M8 5l5 5-5 5',
  down: 'M5 8l5 5 5-5',
  trash: 'M4 6h12M8 6V4h4v2M6 6l.7 10h6.6L14 6',
  comment: 'M4 5h12v8H9l-3 3v-3H4z',
};
export const Icon = ({ name }: { name: keyof typeof ICONS }) => (
  <svg class="kb-icon" viewBox="0 0 20 20" aria-hidden="true">
    <path d={ICONS[name]} />
  </svg>
);

/** Sets `--c`, which the chip, dot and pill styles are built from. */
export const colorOf = (color: LabelColor) => ({ '--c': `var(--seg-${color})` });

/** A name, with the robot mark when an agent wrote it. */
export const Name = ({ author }: { author: Author }) => (
  <span class="kb-name">
    {author.robot && (
      <span role="img" aria-label="Robot">
        🤖{' '}
      </span>
    )}
    {author.name}
  </span>
);

/**
 * While `on`, a new version of the app doesn't reload the page, which would lose what is only in
 * memory. Letting go waits until the last edit is written, as the reload may follow at once.
 */
function useHold(on = true): void {
  useEffect(() => {
    if (!on) return;
    const release = holdUpdate();
    return () => void saveBoards().then(release);
  }, [on]);
}

const SAVE_MS = 800;

/**
 * Text edited in place. It saves after a pause, on blur, when it goes away and when the app is
 * hidden. While it has focus it shows only what is typed here: refilling it from the store would
 * let someone else's edit erase a sentence being written.
 */
export function DraftText({
  value,
  save,
  label,
  placeholder,
  class: cls = '',
  required = false,
  multiline = false,
  onDone,
  focus = false,
}: {
  value: string;
  /** Returns false if the text was refused; it then stays in the field to be fixed. */
  save: (text: string) => boolean;
  label: string;
  placeholder?: string;
  class?: string;
  /** Empty is never saved; leaving the field empty brings the old text back. */
  required?: boolean;
  /** Enter adds a line. Otherwise it ends the edit. */
  multiline?: boolean;
  onDone?: () => void;
  /** Take the focus, with the text selected, as soon as the field can have it. */
  focus?: boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const saved = useRef('');
  const timer = useRef(0);
  const field = useRef<HTMLTextAreaElement>(null);

  const flush = (): boolean => {
    clearTimeout(timer.current);
    if (draft === null || draft === saved.current || (required && !draft.trim())) return true;
    if (!save(draft)) return false;
    saved.current = draft;
    return true;
  };
  const latest = useRef(flush);
  latest.current = flush;
  useHold(draft !== null);

  useEffect(() => {
    const onHide = () => document.visibilityState === 'hidden' && latest.current();
    document.addEventListener('visibilitychange', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      latest.current();
    };
  }, []);

  useEffect(() => {
    if (!focus) return;
    // The shell keeps a new screen inert until it has settled, so ask until it works.
    const timer = setInterval(() => {
      field.current?.focus();
      if (document.activeElement !== field.current) return;
      field.current?.select();
      clearInterval(timer);
    }, 100);
    return () => clearInterval(timer);
  }, []);

  const shown = draft ?? value;
  return (
    // The copy in ::after makes the field as tall as its text.
    <span class={`kb-grow ${cls}`} data-text={shown}>
      <textarea
        ref={field}
        rows={1}
        aria-label={label}
        placeholder={placeholder}
        value={shown}
        enterkeyhint={multiline ? undefined : 'done'}
        onFocus={() => {
          if (draft !== null) return;
          saved.current = value;
          setDraft(value);
        }}
        onInput={(e) => {
          setDraft(multiline ? e.currentTarget.value : e.currentTarget.value.replace(/\n/g, ' '));
          clearTimeout(timer.current);
          timer.current = window.setTimeout(() => latest.current(), SAVE_MS);
        }}
        onBlur={() => {
          if (latest.current()) setDraft(null);
          onDone?.();
        }}
        onKeyDown={(e) => {
          if (multiline || e.key !== 'Enter' || e.isComposing) return;
          e.preventDefault();
          e.currentTarget.blur();
        }}
      />
    </span>
  );
}

/** One line of text and an Add button. Enter adds and keeps the focus for the next one. */
export function AddText({
  label,
  add,
  focus = false,
  onClose,
}: {
  label: string;
  /** Returns false if it was refused; the text then stays. */
  add: (text: string) => boolean;
  focus?: boolean;
  /** Escape, or leaving it empty. */
  onClose?: () => void;
}) {
  const [text, setText] = useState('');
  const field = useRef<HTMLInputElement>(null);
  useHold();
  useLayoutEffect(() => {
    if (focus) field.current?.focus();
  }, []);
  return (
    <form
      class="kb-add"
      onSubmit={(e) => {
        e.preventDefault();
        if (text.trim() && add(text)) setText('');
      }}
    >
      <input
        ref={field}
        class="kb-input"
        value={text}
        placeholder={label}
        aria-label={label}
        enterkeyhint="done"
        autocomplete="off"
        onInput={(e) => setText(e.currentTarget.value)}
        onBlur={() => !text.trim() && onClose?.()}
        onKeyDown={(e) => {
          if (e.key !== 'Escape' || !onClose) return;
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }}
      />
      {/* Without this the press would take the focus, and the phone keyboard, away. */}
      <button class="kb-button" disabled={!text.trim()} onMouseDown={(e) => e.preventDefault()}>
        Add
      </button>
    </form>
  );
}

export interface PillOption {
  id: string;
  name: string;
  color?: LabelColor;
}
export const PRIORITY_OPTIONS: PillOption[] = [
  { id: 'low', name: 'Low' },
  { id: 'medium', name: 'Medium' },
  { id: 'high', name: 'High', color: 3 },
];

/** A group of pills: pick one (radio buttons), or with `many` any number (checkboxes). */
export function Pills({
  label,
  options,
  picked,
  onPick,
  many = false,
}: {
  label: string;
  options: PillOption[];
  picked: readonly string[];
  onPick: (id: string) => void;
  many?: boolean;
}) {
  const name = useId();
  return (
    <fieldset class="kb-field">
      <legend class="kb-label">{label}</legend>
      <div class="kb-pills">
        {options.map((o) => (
          <label key={o.id} class="kb-pill" style={o.color && colorOf(o.color)}>
            <input
              type={many ? 'checkbox' : 'radio'}
              name={name}
              checked={picked.includes(o.id)}
              onChange={() => onPick(o.id)}
            />
            <span>{o.name}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

const takeFocus = (el: HTMLElement | null) => el?.focus();

/** A button that asks once more, in place, before doing something. */
export function Confirm({
  label,
  question,
  yes,
  onYes,
  danger = false,
  children,
}: {
  label: string;
  question: string;
  yes: string;
  onYes: () => void;
  danger?: boolean;
  /** What the first button shows, if not its label. */
  children?: ComponentChildren;
}) {
  const [asking, setAsking] = useState(false);
  if (!asking)
    return (
      <button
        type="button"
        class={children ? 'kb-icon-button' : `kb-button${danger ? ' kb-danger' : ''}`}
        aria-label={label}
        title={children ? label : undefined}
        onClick={() => setAsking(true)}
      >
        {children ?? label}
      </button>
    );
  return (
    <div class="kb-confirm" role="group" aria-label={question}>
      <p>{question}</p>
      <button
        type="button"
        class={`kb-button ${danger ? 'kb-danger-solid' : 'kb-primary'}`}
        ref={takeFocus}
        onClick={() => {
          setAsking(false);
          onYes();
        }}
      >
        {yes}
      </button>
      <button type="button" class="kb-button" onClick={() => setAsking(false)}>
        Cancel
      </button>
    </div>
  );
}

/** A panel from the right on desktop, the whole screen on a phone. */
export function Sheet({
  label,
  onClose,
  children,
}: {
  label: string;
  onClose: () => void;
  children: ComponentChildren;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const pressedOutside = useRef(false);
  const beside = isSplit.value;
  useHold();
  useLayoutEffect(() => {
    const el = dialog.current!;
    // In split view it covers its own side only, and the other side stays usable.
    if (beside) el.show();
    else el.showModal();
    // Moves must not reach the shell: its swipe would open the menu behind this. The start and end
    // still do, because the shell drops clicks that it didn't see begin as a tap.
    const keep = (e: Event) => e.stopPropagation();
    el.addEventListener('touchmove', keep, { passive: true });
    el.addEventListener('pointermove', keep);
    return () => el.close(); // gives the focus back to what had it before
  }, [beside]);
  return (
    <dialog
      ref={dialog}
      class="kb-sheet"
      aria-label={label}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      // Without a modal, Escape is ours to handle. A picture shown on top has its own.
      onKeyDown={(e) => {
        const from = (e.target as Element).closest('dialog');
        if (e.key === 'Escape' && beside && from === dialog.current) onClose();
      }}
      // Selecting text and letting go outside must not close it, so both ends count.
      onPointerDown={(e) => (pressedOutside.current = e.target === dialog.current)}
      onClick={(e) => e.target === dialog.current && pressedOutside.current && onClose()}
    >
      <div class="kb-sheet-body">
        <div class="kb-sheet-bar">
          <span>{label}</span>
          <button type="button" class="kb-icon-button" aria-label="Close" onClick={onClose}>
            <Icon name="close" />
          </button>
        </div>
        {children}
      </div>
      <Toast />
    </dialog>
  );
}

const TOAST_MS = 4000;
/** Shows `refused` for a moment. An open sheet has its own, as it covers everything else. */
export function Toast() {
  const text = refused.value;
  useEffect(() => {
    if (!text) return;
    const timer = setTimeout(() => (refused.value = null), TOAST_MS);
    return () => clearTimeout(timer);
  }, [text]);
  return (
    <div class="kb-toast" role="status">
      {text && <p>{text}</p>}
    </div>
  );
}
