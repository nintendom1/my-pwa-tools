import { defineCategory } from '../defineCategory';
import { all, any, ext, isFile, nameMatches, olderThan, underPath } from '../match';

const IMG = ['.png', '.jpg', '.jpeg', '.bmp', '.webp'];

export default defineCategory({
  id: 'old-screenshots',
  group: 'media',
  label: 'Old screenshots',
  description: 'Screenshots older than the threshold in Settings (default 90 days).',
  defaultVerdict: 'call',
  rules: [
    {
      id: 'screenshot-files',
      version: 1,
      on: 'file',
      match: all(
        isFile,
        ext(...IMG),
        any(
          nameMatches(
            '^(screenshot|screen ?shot|screen capture|capture|snip|snipaste|shottr)[ _.-]',
          ),
          underPath('(^|/)Screenshots/[^/]+$'),
        ),
        olderThan(90, 'screenshotDays'),
      ),
      evidence: [
        'Image file named like a screenshot (or inside a Screenshots folder)',
        'Older than the screenshot age threshold',
      ],
      confidence: 'medium',
      risk: 'manual',
      recoverability: 'irreplaceable',
      explanation:
        'Old screenshots. Cheap to keep, but easy to forget; they cannot be recreated once deleted.',
      cleanup: 'Review them in File Explorer first, then delete the ones you no longer need.',
      recovery: 'Not recoverable once deleted (unless the Recycle Bin or a backup has them).',
      group: 'dir',
    },
  ],
  examples: {
    positive: [
      {
        tree: {
          'Pictures/Screenshots/Screenshot 2025-01-04 101010.png': {
            size: 900_000,
            mtime: '2025-01-04',
          },
        },
        expect: 'root/Pictures/Screenshots',
        verdict: 'call',
      },
    ],
    // young screenshots and ordinary photos are not flagged
    negative: [
      {
        tree: {
          'Pictures/Screenshots/Screenshot 2099-01-01.png': {
            size: 900_000,
            mtime: 4_070_000_000_000,
          },
        },
      },
      { tree: { 'Pictures/holiday/IMG_0001.jpg': { size: 3_000_000, mtime: '2020-01-01' } } },
    ],
  },
});
