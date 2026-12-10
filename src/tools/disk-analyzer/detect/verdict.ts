import type { Confidence, Recoverability, Risk, Verdict } from '../types';

export interface VerdictInput {
  confidence: Confidence;
  risk: Risk;
  recoverability: Recoverability;
}

/**
 * The one-word answer shown first. Confidence ("what is it?") and risk ("what if I remove it?")
 * stay separate fields; this only combines them for the "What to delete" view.
 */
export function verdictOf({ confidence, risk, recoverability }: VerdictInput): Verdict {
  if (risk === 'protected') return 'keep';
  if (risk === 'high' || risk === 'manual') return 'call';
  if (confidence === 'low') return 'call';
  if (recoverability === 'irreplaceable' || recoverability === 'unknown') return 'call';
  if (
    risk === 'low' &&
    confidence === 'high' &&
    (recoverability === 'auto' || recoverability === 'rebuildable')
  )
    return 'safe';
  return 'probably';
}

export const VERDICT_LABEL: Record<Verdict, string> = {
  safe: 'Safe to delete',
  probably: 'Probably safe',
  call: 'Your call',
  keep: 'Keep',
};

export const VERDICT_ORDER: Verdict[] = ['safe', 'probably', 'call', 'keep'];

export const RISK_LABEL: Record<Risk, string> = {
  low: 'Low risk',
  conditional: 'Conditional',
  manual: 'Manual review',
  high: 'High risk',
  protected: 'Protected',
};

export const CONFIDENCE_LABEL: Record<Confidence, string> = {
  high: 'High',
  medium: 'Medium',
  low: 'Low',
};

export const RECOVERABILITY_LABEL: Record<Recoverability, string> = {
  auto: 'Automatically regenerated',
  rebuildable: 'Rebuildable',
  reinstallable: 'Reinstallable',
  redownloadable: 'Redownloadable',
  effort: 'Recoverable with effort',
  unknown: 'Unknown recoverability',
  irreplaceable: 'Potentially irreplaceable',
};
