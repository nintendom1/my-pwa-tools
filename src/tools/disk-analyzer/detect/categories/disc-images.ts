import { defineCategory } from '../defineCategory';
import { all, any, ext, hasMarker, isFile, largerThan } from '../match';

export default defineCategory({
  id: 'disc-images',
  group: 'downloads',
  label: 'Disc images',
  description:
    'ISO and other disc images. Originals dumped from your own discs may be irreplaceable.',
  defaultVerdict: 'call',
  rules: [
    {
      id: 'iso',
      version: 1,
      on: 'file',
      match: all(
        isFile,
        any(
          ext('.iso', '.img', '.mdf', '.nrg', '.cue', '.chd', '.cso'),
          all(ext('.bin'), hasMarker(['*.cue'])),
          all(ext('.bin'), largerThan(512 * 1024 * 1024), hasMarker(['*.cue', '*.iso'])),
        ),
      ),
      evidence: ['Disc image file type'],
      confidence: 'high',
      risk: 'manual',
      recoverability: 'unknown',
      explanation:
        'A disc image. If you made it yourself from a disc, deleting it may mean re-dumping the disc; if it was downloaded, it may be available again.',
      cleanup: 'Confirm you still have the original disc or can download it again, then delete.',
      recovery: 'Re-download or re-dump from the original disc.',
    },
  ],
  examples: {
    positive: [
      {
        tree: { 'Games/disc1.iso': 4_000_000_000 },
        expect: 'root/Games/disc1.iso',
        verdict: 'call',
      },
    ],
    negative: [{ tree: { 'Games/firmware.bin': 4_000_000_000 } }],
  },
});
