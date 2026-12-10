import { defineCategory } from '../defineCategory';
import { all, containsExt, dirNamed, isDir, nameMatches } from '../match';

export default defineCategory({
  id: 'media-cache',
  group: 'caches',
  label: 'Media cache',
  description:
    'Render, preview and peak-file caches that video and photo editors rebuild on demand.',
  defaultVerdict: 'safe',
  rules: [
    {
      id: 'resolve-cacheclip',
      version: 1,
      match: all(dirNamed('CacheClip'), containsExt('.dvcc', '.pfl')),
      evidence: [
        'Folder is named CacheClip',
        'Contains DaVinci Resolve cache files (.dvcc / .pfl)',
      ],
      confidence: 'high',
      risk: 'low',
      recoverability: 'auto',
      ecosystem: 'DaVinci Resolve',
      explanation:
        'DaVinci Resolve render cache and audio waveform files. Resolve recreates them when clips are played or rendered, so playback may be slower at first.',
      cleanup:
        'In DaVinci Resolve: Playback → Delete Render Cache → All (close other projects first).',
      recovery: 'Resolve regenerates the cache automatically.',
    },
    {
      id: 'premiere-media-cache',
      version: 1,
      match: all(dirNamed('Media Cache Files', 'Media Cache'), containsExt('.cfa', '.pek', '.ims')),
      evidence: ['Contains Adobe conformed-audio / peak files (.cfa / .pek)'],
      confidence: 'high',
      risk: 'low',
      recoverability: 'auto',
      ecosystem: 'Adobe Premiere / After Effects',
      explanation:
        'Adobe media cache: conformed audio and peak files regenerated when a project is opened.',
      cleanup: 'In Premiere Pro: Preferences → Media Cache → Delete (while no project is open).',
      recovery: 'Adobe apps re-index media the next time a project is opened.',
    },
    {
      id: 'lightroom-previews',
      version: 1,
      match: all(isDir, nameMatches('Previews\\.lrdata$'), containsExt('.lrprev')),
      evidence: ['Lightroom previews bundle (.lrdata) containing .lrprev files'],
      confidence: 'high',
      risk: 'conditional',
      recoverability: 'rebuildable',
      ecosystem: 'Adobe Lightroom',
      explanation:
        'Lightroom Classic preview cache. Rebuilt on demand, but large catalogs take time to re-render.',
      cleanup:
        'Delete from Lightroom: Catalog Settings → File Handling, or delete the .lrdata folder with Lightroom closed.',
      recovery: 'Lightroom rebuilds previews when you browse photos.',
    },
  ],
  examples: {
    positive: [
      {
        tree: { 'Videos/CacheClip/proj1/a.dvcc': 5_000_000, 'Videos/CacheClip/audio/b.pfl': 2000 },
        expect: 'root/Videos/CacheClip',
        verdict: 'safe',
      },
    ],
    // a folder merely called CacheClip is not a Resolve cache
    negative: [{ tree: { 'Projects/CacheClip/notes.txt': 10 } }],
  },
});
