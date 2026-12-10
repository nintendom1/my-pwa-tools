import { defineCategory } from '../defineCategory';
import { all, any, ext, isFile, nameMatches, olderThan, underPath } from '../match';

export default defineCategory({
  id: 'installers',
  group: 'downloads',
  label: 'Installers',
  description: 'Setup programs and packages that were only needed once.',
  defaultVerdict: 'probably',
  rules: [
    {
      id: 'setup-files',
      version: 1,
      on: 'file',
      match: all(
        isFile,
        any(
          all(ext('.msi', '.msix', '.appx'), olderThan(60, 'installerDays')),
          all(
            ext('.exe'),
            any(nameMatches('(setup|install|installer)[-_. ]'), underPath('(^|/)Downloads/[^/]+$')),
            olderThan(60, 'installerDays'),
          ),
        ),
      ),
      evidence: [
        'Installer file type (.exe/.msi) with an installer-style name or in Downloads',
        'Older than the installer age threshold',
      ],
      confidence: 'medium',
      risk: 'conditional',
      recoverability: 'redownloadable',
      explanation:
        'An installer. Once the app is installed it is rarely needed again, but an old version may no longer be offered.',
      cleanup: 'Delete the installer file.',
      recovery: "Download it again from the vendor's site (older versions may not be available).",
    },
  ],
  examples: {
    positive: [
      {
        tree: { 'Old/Example App Setup-v2.0.1.exe': { size: 330_000_000, mtime: '2026-04-28' } },
        expect: 'root/Old/Example App Setup-v2.0.1.exe',
        verdict: 'probably',
      },
    ],
    negative: [{ tree: { 'Tools/portable-tool.exe': { size: 3_000_000, mtime: '2020-01-01' } } }],
  },
});
