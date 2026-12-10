import { defineCategory } from '../defineCategory';
import { all, ext, isFile, siblingDirOfStem } from '../match';

export default defineCategory({
  id: 'extracted-archives',
  group: 'downloads',
  label: 'Already-extracted archives',
  description:
    'A .zip sitting next to a folder with the same name: one of the two is likely redundant.',
  defaultVerdict: 'probably',
  rules: [
    {
      id: 'zip-next-to-folder',
      version: 1,
      on: 'file',
      match: all(isFile, ext('.zip'), siblingDirOfStem),
      probe: 'zip-vs-sibling',
      evidence: ['A folder with the same name sits next to this .zip'],
      confidence: 'medium',
      risk: 'conditional',
      recoverability: 'rebuildable',
      explanation:
        'The folder name matches the archive name. If the archive contents match the folder, keep one of the two (the archive is smaller to keep; the folder is ready to use).',
      cleanup:
        'Delete either the .zip or the extracted folder, after confirming they contain the same files.',
      recovery: 'Extract the archive again, or re-zip the folder.',
    },
  ],
  examples: {
    positive: [
      {
        tree: { 'releases/app-1.0.zip': 200_000_000, 'releases/app-1.0/app.exe': 400_000_000 },
        expect: 'root/releases/app-1.0.zip',
        verdict: 'probably',
      },
    ],
    negative: [
      { tree: { 'releases/app-1.0.zip': 200_000_000, 'releases/other/app.exe': 400_000_000 } },
    ],
  },
});
