import { defineCategory, type RuleDef } from '../defineCategory';
import { all, dirNamed, hasChild, underPath } from '../match';

const pkg = (
  id: string,
  ecosystem: string,
  re: string,
  cleanup: string,
  extra: Partial<RuleDef> = {},
): RuleDef => ({
  id,
  version: 1,
  match: underPath(re),
  evidence: [`Located in a known ${ecosystem} cache path`],
  confidence: 'high',
  risk: 'conditional',
  recoverability: 'redownloadable',
  ecosystem,
  explanation: `${ecosystem} download cache. Packages are downloaded again when needed, which needs a network connection.`,
  cleanup,
  recovery: 'Packages are fetched again on demand.',
  ...extra,
});

export default defineCategory({
  id: 'package-cache',
  group: 'caches',
  label: 'Package manager caches',
  description: 'Downloaded packages kept by npm, pnpm, pip, NuGet, Gradle, Cargo and others.',
  defaultVerdict: 'probably',
  rules: [
    {
      ...pkg('npm', 'npm', '', 'npm cache clean --force'),
      match: all(dirNamed('_cacache'), hasChild('index-v5', 'content-v2')),
      evidence: ['Contains an npm content-addressable cache (index-v5 / content-v2)'],
    },
    pkg('pnpm', 'pnpm', '(^|/)(pnpm/store/v\\d+|\\.pnpm-store(/v\\d+)?)$', 'pnpm store prune'),
    pkg('yarn', 'Yarn', '(^|/)Yarn/Cache$', 'yarn cache clean'),
    pkg('pip', 'pip', '(^|/)pip/[Cc]ache$', 'pip cache purge'),
    pkg(
      'nuget',
      'NuGet',
      '(^|/)(\\.nuget/packages|NuGet/(v3-cache|plugins-cache))$',
      'dotnet nuget locals all --clear',
    ),
    pkg(
      'gradle',
      'Gradle',
      '(^|/)\\.gradle/caches$',
      'Delete ~/.gradle/caches (or run gradle --stop first)',
    ),
    pkg(
      'maven',
      'Maven',
      '(^|/)\\.m2/repository$',
      'Delete ~/.m2/repository (dependencies are re-resolved on the next build)',
    ),
    pkg(
      'cargo',
      'Cargo',
      '(^|/)\\.cargo/(registry|git)$',
      'cargo cache --autoclean   (needs cargo-cache) or delete the folder',
    ),
    pkg(
      'conda',
      'Conda',
      '(^|/)(miniconda3|anaconda3|miniforge3|mambaforge)/pkgs$',
      'conda clean --all',
    ),
  ],
  examples: {
    positive: [
      {
        tree: { 'Local/pip/Cache/http/a': 9000 },
        expect: 'root/Local/pip/Cache',
        verdict: 'probably',
      },
      {
        tree: {
          'npm-cache/_cacache/index-v5/aa': 40,
          'npm-cache/_cacache/content-v2/sha512/x': 9000,
        },
        expect: 'root/npm-cache/_cacache',
      },
    ],
    negative: [{ tree: { 'Work/Cache/a.txt': 9000, 'Work/pip-notes/readme.md': 10 } }],
  },
});
