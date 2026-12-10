import { useEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import {
  CircleCheck,
  CircleHelp,
  Info as InfoIcon,
  Lock,
  OctagonAlert,
  TriangleAlert,
  Copy,
  Check,
} from 'lucide-preact';
import { fmtBytes } from '../format';
import {
  CONFIDENCE_LABEL,
  RECOVERABILITY_LABEL,
  RISK_LABEL,
  VERDICT_LABEL,
} from '../detect/verdict';
import type { Confidence, Finding, Recoverability, Risk, Verdict } from '../types';

const VERDICT_ICON = {
  safe: CircleCheck,
  probably: CircleHelp,
  call: TriangleAlert,
  keep: Lock,
} as const;
const RISK_ICON = {
  low: CircleCheck,
  conditional: CircleHelp,
  manual: TriangleAlert,
  high: OctagonAlert,
  protected: Lock,
} as const;

/** Colour is never the only signal: every chip carries an icon and a text label. */
export function VerdictChip({ v, compact }: { v: Verdict; compact?: boolean }) {
  const Icon = VERDICT_ICON[v];
  return (
    <span class={`chip v-${v}`} title={VERDICT_LABEL[v]}>
      <Icon size={13} aria-hidden="true" />
      {!compact && VERDICT_LABEL[v]}
      {compact && <span class="sr">{VERDICT_LABEL[v]}</span>}
    </span>
  );
}

export function RiskChip({ r }: { r: Risk }) {
  const Icon = RISK_ICON[r];
  return (
    <span class={`chip r-${r}`}>
      <Icon size={13} aria-hidden="true" />
      {RISK_LABEL[r]}
    </span>
  );
}

export const ConfChip = ({ c }: { c: Confidence }) => (
  <span class={`conf c-${c}`}>{CONFIDENCE_LABEL[c]}</span>
);
export const RecovLabel = ({ r }: { r: Recoverability }) => <>{RECOVERABILITY_LABEL[r]}</>;

/** Size with "≈" when relationships (links, hard links, placeholders) could not be verified. */
export function SizeText({ f, bytes }: { f?: Pick<Finding, 'uncertain'>; bytes: number }) {
  return (
    <span
      class="num"
      title={
        f?.uncertain ? 'Approximate: some size relationships could not be verified' : undefined
      }
    >
      {f?.uncertain ? '≈ ' : ''}
      {fmtBytes(bytes)}
    </span>
  );
}

/** An (i) button with a small popover. Opens on tap, hover or keyboard focus. */
export function Info({
  children,
  label = 'More information',
}: {
  children: ComponentChildren;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  return (
    <span class="info" ref={ref}>
      <button
        type="button"
        class="icon-btn small"
        aria-label={label}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <InfoIcon size={14} />
      </button>
      {open && (
        <span class="popover" role="note">
          {children}
        </span>
      )}
    </span>
  );
}

/** Stacked share bar (safe / probably / your call / keep) used on tiles and categories. */
export function RiskBar({ parts }: { parts: Partial<Record<Verdict, number>> }) {
  const total = Object.values(parts).reduce((a, b) => a + (b ?? 0), 0) || 1;
  return (
    <span
      class="riskbar"
      role="img"
      aria-label={Object.entries(parts)
        .map(([k, v]) => `${VERDICT_LABEL[k as Verdict]} ${fmtBytes(v ?? 0)}`)
        .join(', ')}
    >
      {(['safe', 'probably', 'call', 'keep'] as Verdict[]).map(
        (k) =>
          (parts[k] ?? 0) > 0 && (
            <i key={k} class={`v-${k}`} style={{ width: `${((parts[k] ?? 0) / total) * 100}%` }} />
          ),
      )}
    </span>
  );
}

export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      class="btn small ghost"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
        } catch {
          const ta = document.createElement('textarea');
          ta.value = text;
          document.body.append(ta);
          ta.select();
          document.execCommand('copy');
          ta.remove();
        }
        setDone(true);
        window.setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? <Check size={14} /> : <Copy size={14} />}
      {done ? 'Copied' : label}
    </button>
  );
}

export function Empty({ title, children }: { title: string; children?: ComponentChildren }) {
  return (
    <div class="empty-note">
      <strong>{title}</strong>
      {children && <p>{children}</p>}
    </div>
  );
}
