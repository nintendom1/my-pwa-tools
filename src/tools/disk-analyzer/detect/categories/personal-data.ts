import { defineCategory } from '../defineCategory';
import { all, dirNamed, hasChild, isDir } from '../match';

export default defineCategory({
  id: 'personal-data',
  group: 'other',
  label: 'Personal data exports',
  description: 'Data-request archives from Google, Discord, Twitch and similar services.',
  defaultVerdict: 'call',
  rules: [
    {
      id: 'takeout-and-data-requests',
      version: 1,
      match: any3(),
      evidence: [
        'Folder layout matches a service data-export (Google Takeout, Discord package, Twitch data request)',
      ],
      confidence: 'medium',
      risk: 'manual',
      recoverability: 'redownloadable',
      explanation:
        'A copy of your account data from an online service. It is private and may contain messages or history; you can request it again, but not always instantly.',
      cleanup: 'Skim it for anything you want to keep, then delete the folder.',
      recovery: 'Request a new export from the service.',
    },
  ],
  examples: {
    positive: [
      {
        tree: { 'Exports/Takeout/archive_browser.html': 10, 'Exports/Takeout/Drive/a.zip': 9000 },
        expect: 'root/Exports/Takeout',
      },
    ],
    negative: [{ tree: { 'Exports/Takeout/readme.txt': 10 } }],
  },
});

function any3() {
  return {
    t: 'any' as const,
    of: [
      all(dirNamed('Takeout'), hasChild('archive_browser.html')),
      all(isDir, hasChild('messages'), hasChild('account'), hasChild('activity')),
      all(dirNamed('request'), hasChild('site_history')),
    ],
  };
}
