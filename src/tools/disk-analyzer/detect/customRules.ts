// Phase 3: user-defined rules. They use the same declarative matcher schema as the built-in
// categories, so a custom rule is just another RuleDef attached to an existing category.
import type { Confidence, Recoverability, Risk } from '../types';
import { categoryById } from './categories';
import type { RuleDef } from './defineCategory';
import { validateMatcher } from './match';

export interface CompiledCustomRule {
  categoryId: string;
  rule: RuleDef;
}

const RISKS: Risk[] = ['low', 'conditional', 'manual', 'high', 'protected'];
const CONFS: Confidence[] = ['high', 'medium', 'low'];
const RECOVS: Recoverability[] = [
  'auto',
  'rebuildable',
  'reinstallable',
  'redownloadable',
  'effort',
  'unknown',
  'irreplaceable',
];

export const CUSTOM_RULES_EXAMPLE = `[
  {
    "id": "my-render-cache",
    "category": "media-cache",
    "on": "dir",
    "match": { "t": "all", "of": [
      { "t": "dirNamed", "names": ["MyEditorCache"] },
      { "t": "containsExt", "exts": [".tmpcache"] }
    ]},
    "risk": "low",
    "confidence": "high",
    "recoverability": "auto",
    "explanation": "Cache of my editor.",
    "cleanup": "Delete from the editor's settings."
  }
]`;

/** Parses and validates the JSON typed in Settings. Never throws: returns readable errors. */
export function parseCustomRules(json: string): { rules: CompiledCustomRule[]; errors: string[] } {
  const rules: CompiledCustomRule[] = [];
  const errors: string[] = [];
  if (!json.trim()) return { rules, errors };
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch (e) {
    return { rules, errors: [`Not valid JSON: ${(e as Error).message}`] };
  }
  if (!Array.isArray(data)) return { rules, errors: ['Expected a JSON list of rules.'] };
  data.forEach((raw, i) => {
    const at = `rule ${i + 1}`;
    try {
      const o = raw as Record<string, unknown>;
      if (typeof o.id !== 'string' || !o.id) throw new Error('"id" is required');
      if (typeof o.category !== 'string' || !categoryById.has(o.category))
        throw new Error(`"category" must be one of: ${[...categoryById.keys()].join(', ')}`);
      const risk = (o.risk ?? 'manual') as Risk;
      const confidence = (o.confidence ?? 'medium') as Confidence;
      const recoverability = (o.recoverability ?? 'unknown') as Recoverability;
      if (!RISKS.includes(risk)) throw new Error(`"risk" must be one of ${RISKS.join(', ')}`);
      if (!CONFS.includes(confidence))
        throw new Error(`"confidence" must be one of ${CONFS.join(', ')}`);
      if (!RECOVS.includes(recoverability))
        throw new Error(`"recoverability" must be one of ${RECOVS.join(', ')}`);
      const on = o.on === 'file' ? 'file' : 'dir';
      rules.push({
        categoryId: o.category,
        rule: {
          id: `custom:${o.id}`,
          version: 1,
          on,
          match: validateMatcher(o.match),
          evidence: [`Matched your custom rule "${o.id}"`],
          confidence,
          risk,
          recoverability,
          explanation:
            typeof o.explanation === 'string'
              ? o.explanation
              : 'Matched a custom rule you defined.',
          cleanup: typeof o.cleanup === 'string' ? o.cleanup : 'Review before removing.',
          recovery:
            typeof o.recovery === 'string' ? o.recovery : 'Depends on what the rule describes.',
          reclaimFraction: risk === 'protected' ? 0 : 1,
        },
      });
    } catch (e) {
      errors.push(`${at}: ${(e as Error).message}`);
    }
  });
  return { rules, errors };
}
