import { defineCategory, type RuleDef } from '../defineCategory';
import { all, dirNamed, hasMarker, not } from '../match';
import { ECOSYSTEMS } from '../ecosystems';

const node = ECOSYSTEMS.find((e) => e.id === 'node')!;

const rules: RuleDef[] = [
  {
    id: 'node_modules',
    version: 1,
    match: all(dirNamed('node_modules'), hasMarker(node.markers, 2)),
    markers: node.markers,
    lockfiles: node.lockfiles,
    evidence: ['Directory is named node_modules'],
    confidence: 'high',
    risk: 'low',
    recoverability: 'rebuildable',
    ecosystem: 'Node.js',
    explanation: 'Installed npm packages. They are downloaded again from the package manifest.',
    cleanup: 'Delete the node_modules folder (close editors and dev servers first).',
    recovery: node.restore,
    activityAware: true,
  },
  {
    // A name alone is not proof: without a manifest this may be something else entirely.
    id: 'node_modules-no-manifest',
    version: 1,
    match: all(dirNamed('node_modules'), not(hasMarker(node.markers, 2))),
    evidence: ['Directory is named node_modules', 'No package.json found next to it or above it'],
    confidence: 'low',
    risk: 'manual',
    recoverability: 'unknown',
    ecosystem: 'Node.js',
    explanation:
      'Named like an npm dependency folder, but no package.json was found, so it cannot be restored from a manifest.',
    cleanup: 'Inspect the folder before removing anything.',
    recovery: 'Not reproducible from this location: no manifest was found.',
  },
];

export default defineCategory({
  id: 'dependencies',
  group: 'dev',
  label: 'Dependencies',
  description: 'Installed packages that the project manifest can download again.',
  defaultVerdict: 'safe',
  rules,
  examples: {
    positive: [
      {
        tree: {
          'proj/package.json': 200,
          'proj/package-lock.json': 900,
          'proj/node_modules/a/index.js': 5000,
        },
        expect: 'root/proj/node_modules',
        verdict: 'safe',
      },
      {
        // monorepo: the manifest lives one level up
        tree: { 'mono/package.json': 100, 'mono/web/node_modules/x/i.js': 400 },
        expect: 'root/mono/web/node_modules',
      },
    ],
    negative: [{ tree: { 'photos/node_modules_backup/a.jpg': 400, 'photos/note.txt': 1 } }],
  },
});
