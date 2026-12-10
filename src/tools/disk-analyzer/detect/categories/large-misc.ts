import { defineCategory } from '../defineCategory';
import { all, isFile, largerThan } from '../match';

export default defineCategory({
  id: 'large-misc',
  group: 'other',
  label: 'Large miscellaneous',
  description: 'Big files that match nothing else. Shown so they are not invisible, never as safe.',
  defaultVerdict: 'call',
  rules: [
    {
      id: 'big-unknown-file',
      version: 1,
      on: 'file',
      match: all(isFile, largerThan(500 * 1024 * 1024)),
      evidence: ['File is larger than 500 MB and matched no other rule'],
      confidence: 'low',
      risk: 'manual',
      recoverability: 'unknown',
      explanation:
        'A large file the analyzer could not identify. Open it or check its folder to decide.',
      cleanup: 'Inspect the file before removing anything.',
      recovery: 'Unknown.',
    },
  ],
  examples: {
    positive: [
      {
        tree: { 'Stuff/mystery.dat': 900_000_000 },
        expect: 'root/Stuff/mystery.dat',
        verdict: 'call',
      },
    ],
    negative: [{ tree: { 'Stuff/small.dat': 90_000_000 } }],
  },
});
