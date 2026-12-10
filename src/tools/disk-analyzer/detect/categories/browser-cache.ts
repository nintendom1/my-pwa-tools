import { defineCategory } from '../defineCategory';
import { all, containsExt, dirNamed, fileNamed, isFile, underPath } from '../match';

export default defineCategory({
  id: 'browser-cache',
  group: 'caches',
  label: 'Browser & app caches',
  description:
    'Cache folders of browsers and Electron apps, thumbnails, temp files and crash dumps.',
  defaultVerdict: 'safe',
  rules: [
    {
      // Only the cache sub-folders: never the profile that holds logins, history and settings.
      id: 'chromium-cache',
      version: 1,
      match: underPath(
        '(^|/)(Google/Chrome|Microsoft/Edge|BraveSoftware/Brave-Browser|Vivaldi)/User Data/[^/]+/(Cache|Code Cache|GPUCache|Service Worker/CacheStorage)$',
      ),
      evidence: [
        'Cache sub-folder inside a Chromium browser profile (the profile itself is protected)',
      ],
      confidence: 'high',
      risk: 'low',
      recoverability: 'auto',
      ecosystem: 'Chromium browser',
      explanation: 'Cached web pages and compiled code. The browser refills it as you browse.',
      cleanup:
        'In the browser: Settings → Privacy → Delete browsing data → "Cached images and files".',
      recovery: 'Pages load slightly slower once while the cache refills.',
    },
    {
      id: 'electron-cache',
      version: 1,
      match: underPath(
        '(^|/)(Discord|Slack|Code|Microsoft Teams|Spotify|Notion|Signal)/(Cache|Code Cache|GPUCache|CachedData)$',
      ),
      evidence: ['Cache folder directly inside a known Electron app data folder'],
      confidence: 'high',
      risk: 'low',
      recoverability: 'auto',
      ecosystem: 'Electron app',
      explanation:
        'Cache of an Electron-based app. Settings and accounts are stored elsewhere and are not affected.',
      cleanup: 'Close the app, then delete the folder.',
      recovery: 'The app recreates its cache on the next launch.',
    },
    {
      id: 'windows-temp',
      version: 1,
      match: underPath('(^|/)(AppData/Local|Local|Windows)/Temp$'),
      evidence: ['Located at the Windows temporary-files path'],
      confidence: 'high',
      risk: 'conditional',
      recoverability: 'auto',
      ecosystem: 'Windows',
      explanation:
        'Temporary files left by apps and installers. Files in use by a running program cannot be removed.',
      cleanup: 'Windows Settings → System → Storage → Temporary files, or run Disk Cleanup.',
      recovery: 'Apps recreate temporary files as needed.',
    },
    {
      id: 'crash-dumps',
      version: 1,
      match: all(dirNamed('CrashDumps'), containsExt('.dmp')),
      evidence: ['Folder named CrashDumps containing .dmp files'],
      confidence: 'high',
      risk: 'low',
      recoverability: 'unknown',
      ecosystem: 'Windows',
      explanation:
        'Memory dumps written when programs crash. Only useful if you are debugging that crash.',
      cleanup: 'Delete the .dmp files (or Settings → Storage → Temporary files).',
      recovery: 'A new dump is written if the program crashes again.',
    },
    {
      id: 'thumbnail-cache',
      version: 1,
      on: 'file',
      match: all(
        isFile,
        fileNamed('thumbcache_*.db', 'iconcache_*.db'),
        underPath('(^|/)Windows/Explorer/'),
      ),
      evidence: ['Windows Explorer thumbnail/icon cache database'],
      confidence: 'high',
      risk: 'low',
      recoverability: 'auto',
      ecosystem: 'Windows',
      explanation: 'Explorer thumbnail cache; rebuilt as you browse folders.',
      cleanup: 'Settings → System → Storage → Temporary files → Thumbnails.',
      recovery: 'Explorer regenerates thumbnails automatically.',
      group: 'dir',
    },
  ],
  examples: {
    positive: [
      {
        tree: {
          'Local/Google/Chrome/User Data/Default/Cache/data_0': 9000,
          'Local/Google/Chrome/User Data/Default/Login Data': 90,
        },
        expect: 'root/Local/Google/Chrome/User Data/Default/Cache',
      },
    ],
    negative: [{ tree: { 'Projects/app/Cache/a.bin': 9000, 'Projects/Temp/b.txt': 3 } }],
  },
});
