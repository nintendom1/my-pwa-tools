// Runs gitleaks with .gitleaks.local.toml (private, gitignored) when present.
// Default: staged changes (pre-commit). `--push`: every commit not yet on the remote (pre-push),
// which also catches commits made with `git commit --no-verify`.
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const git = (...a) => spawnSync('git', a, { encoding: 'utf8' });

const local = '.gitleaks.local.toml';
const config = existsSync(local) ? local : '.gitleaks.toml';
if (config === '.gitleaks.toml') {
  console.log(
    `gitleaks: ${local} not found, private name/email patterns are NOT active (see README).`,
  );
}

const probe = spawnSync('gitleaks', ['version'], { encoding: 'utf8', shell: true });
if (probe.status !== 0) {
  console.error(
    'gitleaks is not installed. Install: `winget install gitleaks` or `brew install gitleaks`.',
  );
  process.exit(process.env.GITLEAKS_OPTIONAL === '1' ? 0 : 1);
}

const base = ['--redact', '--no-banner', '-c', config];
let args;
if (process.argv.includes('--push')) {
  const up = git('rev-parse', '--abbrev-ref', '@{upstream}');
  const remote =
    up.status === 0
      ? up.stdout.trim()
      : git('rev-parse', '--verify', '-q', 'origin/main').status === 0
        ? 'origin/main'
        : '';
  args = ['git', ...base, ...(remote ? ['--log-opts', `${remote}..HEAD`] : [])];
} else {
  args = ['git', '--staged', ...base];
}
const run = spawnSync('gitleaks', args, { stdio: 'inherit', shell: true });
process.exit(run.status ?? 1);
