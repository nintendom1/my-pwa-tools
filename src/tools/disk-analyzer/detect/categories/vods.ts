import { defineCategory } from '../defineCategory';
import { all, ext, isFile, nameMatches } from '../match';

export default defineCategory({
  id: 'vods',
  group: 'media',
  label: 'Downloaded streams / VODs',
  description: 'Downloaded stream archives and videos that carry a platform id in the file name.',
  defaultVerdict: 'call',
  rules: [
    {
      id: 'platform-id-in-name',
      version: 1,
      on: 'file',
      match: all(
        isFile,
        ext('.mp4', '.mkv', '.webm', '.ts', '.m4a'),
        nameMatches('\\[(v\\d{6,}|[\\w-]{11})\\]\\.\\w+$'),
      ),
      evidence: [
        'File name ends with a platform id in brackets, e.g. [v123456789] (Twitch VOD) or an 11-character video id',
      ],
      confidence: 'medium',
      risk: 'manual',
      recoverability: 'unknown',
      explanation:
        'A downloaded stream or video. The original may have expired or been deleted by its owner, so it may not be downloadable again.',
      cleanup: 'Review in File Explorer first, then delete what you no longer want.',
      recovery: 'Re-download if the platform still hosts it (VODs are removed after a while).',
      group: 'dir',
    },
  ],
  examples: {
    positive: [
      {
        tree: { 'Archive/Clips/Big stream [v1000000001].mp4': 12_000_000_000 },
        expect: 'root/Archive/Clips',
        verdict: 'call',
      },
    ],
    negative: [
      {
        tree: { 'Archive/Clips/holiday.mp4': 12_000_000_000, 'Archive/Clips/page [v1].mp4': 5000 },
      },
    ],
  },
});
