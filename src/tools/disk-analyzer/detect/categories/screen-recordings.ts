import { defineCategory } from '../defineCategory';
import { all, any, ext, isFile, nameMatches, underPath } from '../match';

export default defineCategory({
  id: 'screen-recordings',
  group: 'media',
  label: 'Screen recordings & clips',
  description: 'Game and screen captures (OBS, Xbox Game Bar, ShadowPlay), grouped by month.',
  defaultVerdict: 'call',
  rules: [
    {
      id: 'dated-captures',
      version: 1,
      on: 'file',
      match: all(
        isFile,
        ext('.mp4', '.mkv', '.mov', '.webm', '.avi'),
        any(
          nameMatches('^\\d{4}-\\d{2}-\\d{2}[ _T]\\d{2}[-.:]\\d{2}[-.:]\\d{2}'),
          nameMatches('\\d{4}[.-]\\d{2}[.-]\\d{2} - \\d{2}[.-]\\d{2}[.-]\\d{2}'),
          underPath('(^|/)Captures/[^/]+$'),
        ),
      ),
      evidence: [
        'Video file named with a capture timestamp (OBS / Game Bar / ShadowPlay style) or inside a Captures folder',
      ],
      confidence: 'medium',
      risk: 'manual',
      recoverability: 'irreplaceable',
      explanation:
        'Personal recordings. Only you know which are worth keeping; they cannot be recreated.',
      cleanup: 'Review a month at a time in File Explorer, then delete the clips you do not need.',
      recovery: 'Not recoverable once deleted (unless the Recycle Bin or a backup has them).',
      group: 'month',
    },
  ],
  examples: {
    positive: [
      {
        tree: {
          'Videos/2026-11-08_19-51-25.mp4': { size: 280_000_000, mtime: '2026-11-08' },
          'Videos/2026-11-09_10-00-00.mp4': { size: 20_000_000, mtime: '2026-11-09' },
        },
        expect: 'root/Videos#2026-11',
        verdict: 'call',
      },
    ],
    negative: [{ tree: { 'Videos/holiday-clip.mp4': 280_000_000 } }],
  },
});
