import { defineCategory } from '../defineCategory';
import { all, ext, isFile, nameMatches, underPath } from '../match';

export default defineCategory({
  id: 'game-files',
  group: 'other',
  label: 'Game & mod files',
  description: 'Patch and mod archives. Game saves are never listed here: they are protected.',
  defaultVerdict: 'call',
  rules: [
    {
      id: 'patch-and-mod-archives',
      version: 1,
      on: 'file',
      match: all(
        isFile,
        ext('.bin', '.zip', '.7z', '.rar', '.xdelta', '.ppf', '.patch'),
        nameMatches('(patch|mod|translation|update)', 'i'),
        underPath('(^|/)(Game Patches|Mods|My Mods|Patches)/|patch'),
      ),
      evidence: ['Archive or patch file whose name or folder says patch/mod'],
      confidence: 'medium',
      risk: 'manual',
      recoverability: 'unknown',
      explanation:
        'Game patch or mod files. They may be needed to reinstall a modded game, and the original download may be gone.',
      cleanup:
        'Make sure the game is already patched (or the patch is available elsewhere), then delete.',
      recovery: 'Re-download from the original source if it is still online.',
      group: 'dir',
    },
  ],
  examples: {
    positive: [
      {
        tree: {
          'Game Patches/hd-patch-1a.bin': 400_000_000,
          'Game Patches/hd-patch-1b.bin': 400_000_000,
        },
        expect: 'root/Game Patches',
      },
    ],
    negative: [{ tree: { 'Backups/data.bin': 400_000_000 } }],
  },
});
