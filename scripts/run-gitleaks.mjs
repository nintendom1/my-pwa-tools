// Runs gitleaks on staged changes. Uses .gitleaks.local.toml (private, gitignored) when present.
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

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

const args = ['git', '--staged', '--redact', '--no-banner', '-c', config];
const run = spawnSync('gitleaks', args, { stdio: 'inherit', shell: true });
process.exit(run.status ?? 1);
