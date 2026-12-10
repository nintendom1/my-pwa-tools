import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { analyzeSpec, byPath, inCategory } from '../testing';
import { categories } from './categories';
import { renderRulesDoc } from './rulesDoc';

// Table-driven: every category is tested from its own positive/negative examples, so a new
// category is covered automatically as soon as it is added to categories/index.ts.
describe('categories', () => {
  it('have unique ids and complete rule text', () => {
    expect(new Set(categories.map((c) => c.id)).size).toBe(categories.length);
    for (const c of categories) {
      expect(c.label, c.id).toBeTruthy();
      for (const r of c.rules) {
        expect(r.evidence.length, `${c.id}/${r.id} evidence`).toBeGreaterThan(0);
        expect(r.cleanup, `${c.id}/${r.id} cleanup`).toBeTruthy();
        expect(r.recovery, `${c.id}/${r.id} recovery`).toBeTruthy();
      }
    }
  });

  for (const cat of categories.filter((c) => !c.computed)) {
    describe(cat.id, () => {
      it('has examples', () => {
        expect(cat.examples.positive.length, 'positive example').toBeGreaterThan(0);
        expect(
          cat.examples.negative.length,
          'negative example (a misleading name)',
        ).toBeGreaterThan(0);
      });
      cat.examples.positive.forEach((ex, i) => {
        it(`matches positive example ${i + 1}`, async () => {
          const { findings } = await analyzeSpec(ex.tree);
          const hit = ex.expect
            ? byPath(inCategory(findings, cat.id), ex.expect)
            : inCategory(findings, cat.id)[0];
          expect(
            hit,
            `finding ${ex.expect} in ${cat.id}; got ${findings.map((f) => `${f.category}:${f.path}`).join(', ')}`,
          ).toBeDefined();
          if (ex.verdict) expect(hit!.verdict).toBe(ex.verdict);
        });
      });
      cat.examples.negative.forEach((ex, i) => {
        it(`ignores negative example ${i + 1}`, async () => {
          const { findings } = await analyzeSpec(ex.tree);
          expect(inCategory(findings, cat.id).map((f) => f.path)).toEqual([]);
        });
      });
    });
  }
});

describe('generated rules documentation', () => {
  it('docs/disk-analyzer/rules.md is up to date (run `npm run docs:rules`)', () => {
    expect(readFileSync('docs/disk-analyzer/rules.md', 'utf8').replace(/\r\n/g, '\n')).toBe(
      renderRulesDoc(),
    );
  });
});
