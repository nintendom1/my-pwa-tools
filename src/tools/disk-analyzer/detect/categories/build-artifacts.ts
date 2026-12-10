import { defineCategory, type RuleDef } from '../defineCategory';
import { all, any, containsExt, dirNamed, ext, hasMarker, isFile, not } from '../match';
import { ECOSYSTEMS } from '../ecosystems';

// One rule per (ecosystem, artifact folder). A folder name is never enough on its own: the
// ecosystem's manifest must be next to it (or in a parent folder, for monorepos).
const rules: RuleDef[] = [];
for (const e of ECOSYSTEMS) {
  for (const art of e.build ?? []) {
    if (art.includes('*')) continue; // file patterns are handled below
    const pycache = art === '__pycache__';
    rules.push({
      id: `${e.id}:${art}`,
      version: 1,
      match: pycache
        ? all(dirNamed(art), containsExt('.pyc'))
        : all(dirNamed(art), hasMarker(e.markers, 2)),
      markers: e.markers,
      lockfiles: e.lockfiles,
      evidence: pycache ? ['Contains compiled .pyc files'] : [`Directory is named ${art}`],
      confidence: 'high',
      risk: 'low',
      recoverability: art === '__pycache__' || art.endsWith('_cache') ? 'auto' : 'rebuildable',
      ecosystem: e.name,
      explanation: `Generated ${e.name} output that is recreated by the build.`,
      cleanup: `Delete the ${art} folder.`,
      recovery: e.restore,
      activityAware: true,
    });
  }
}

// Name-only fallback for the most recognisable build folders: shown, but never "safe".
for (const n of ['target', 'dist', 'build']) {
  rules.push({
    id: `name-only:${n}`,
    version: 1,
    match: all(dirNamed(n), not(any(...ECOSYSTEMS.map((e) => hasMarker(e.markers, 2))))),
    evidence: [`Directory is named ${n}`, 'No project manifest was found next to it or above it'],
    confidence: 'low',
    risk: 'manual',
    recoverability: 'unknown',
    explanation:
      'Looks like build output by name, but there is no project here to rebuild it from.',
    cleanup: 'Inspect the folder before removing anything.',
    recovery: 'Not reproducible from this location: no manifest was found.',
  });
}

rules.push({
  id: 'typescript:tsbuildinfo',
  version: 1,
  on: 'file',
  match: all(isFile, ext('.tsbuildinfo'), hasMarker(['tsconfig*.json'], 2)),
  evidence: ['TypeScript incremental build cache'],
  confidence: 'high',
  risk: 'low',
  recoverability: 'auto',
  ecosystem: 'TypeScript',
  explanation: 'TypeScript incremental build state; regenerated on the next compile.',
  cleanup: 'Delete the .tsbuildinfo file.',
  recovery: 'tsc --build',
});

export default defineCategory({
  id: 'build-artifacts',
  group: 'dev',
  label: 'Build artifacts',
  description: 'Generated output (compiled code, bundles, caches) that a build recreates.',
  defaultVerdict: 'safe',
  rules,
  examples: {
    positive: [
      {
        tree: {
          'engine/Cargo.toml': 300,
          'engine/Cargo.lock': 900,
          'engine/target/debug/app.exe': 9000,
        },
        expect: 'root/engine/target',
        verdict: 'safe',
      },
      { tree: { 'site/vite.config.ts': 80, 'site/dist/index.js': 400 }, expect: 'root/site/dist' },
      {
        tree: { 'lib/main.py': 10, 'lib/__pycache__/main.cpython-313.pyc': 40 },
        expect: 'root/lib/__pycache__',
      },
    ],
    // names that merely contain the words. (A bare `build` folder with no manifest is reported
    // too, but only as low-confidence manual review: see rules.test.ts.)
    negative: [
      { tree: { 'Documents/building-plans/a.txt': 10, 'Documents/redistribute/b.txt': 10 } },
    ],
  },
});
