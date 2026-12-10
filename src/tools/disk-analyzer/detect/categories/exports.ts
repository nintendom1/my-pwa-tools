import { defineCategory } from '../defineCategory';
import { all, any, ext, isFile, largerThan } from '../match';

const MB = 1024 * 1024;

export default defineCategory({
  id: 'exports',
  group: 'media',
  label: 'Exports & intermediates',
  description:
    'Large rendered exports and editing intermediates that can be re-rendered from a project.',
  defaultVerdict: 'call',
  rules: [
    {
      id: 'large-intermediates',
      version: 1,
      on: 'file',
      match: all(
        isFile,
        any(all(ext('.mov', '.mxf'), largerThan(1024 * MB)), all(ext('.gif'), largerThan(20 * MB))),
      ),
      evidence: ['Large .mov/.mxf (often ProRes/DNxHR intermediates) or oversized .gif export'],
      confidence: 'low',
      risk: 'manual',
      recoverability: 'effort',
      explanation:
        'Likely a rendered export or editing intermediate. It can be re-rendered only if the source project still exists.',
      cleanup: 'Check that the project and source media still exist, then delete the export.',
      recovery: 'Re-render from the project file.',
      group: 'dir',
    },
  ],
  examples: {
    positive: [
      {
        tree: { 'Renders/final.mov': 2_000_000_000, 'Renders/loop.gif': 90_000_000 },
        expect: 'root/Renders',
      },
    ],
    negative: [{ tree: { 'Renders/tiny.gif': 40_000, 'Renders/clip.mov': 5_000_000 } }],
  },
});
