import { defineCategory } from '../defineCategory';
import { all, isFile, olderThan, underPath } from '../match';

export default defineCategory({
  id: 'old-downloads',
  group: 'downloads',
  label: 'Old downloads',
  description:
    'Files that have sat in a Downloads folder longer than the age threshold in Settings.',
  defaultVerdict: 'call',
  rules: [
    {
      id: 'stale-download',
      version: 1,
      on: 'file',
      match: all(isFile, underPath('(^|/)Downloads/[^/]+$'), olderThan(180, 'downloadDays')),
      evidence: [
        'Directly inside a Downloads folder',
        'Not modified for longer than the downloads age threshold',
      ],
      confidence: 'medium',
      risk: 'manual',
      recoverability: 'unknown',
      explanation:
        'Age alone does not make a file disposable. Review them before removing anything.',
      cleanup: 'Review in File Explorer (sort by date), then delete what you no longer need.',
      recovery: 'Depends on the file: documents and receipts may not be downloadable again.',
      group: 'dir',
    },
  ],
  examples: {
    positive: [
      {
        tree: { 'Downloads/report.pdf': { size: 400_000, mtime: '2020-01-01' } },
        expect: 'root/Downloads',
      },
    ],
    negative: [{ tree: { 'Documents/report.pdf': { size: 400_000, mtime: '2020-01-01' } } }],
  },
});
