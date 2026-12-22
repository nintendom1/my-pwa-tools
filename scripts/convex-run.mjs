// Runs an internal Convex function on the live backend, or on the local one with --dev.
import { spawnSync } from 'node:child_process';
import { fileURLToPath, URL } from 'node:url';

const cli = fileURLToPath(new URL('../node_modules/convex/bin/main.js', import.meta.url));

export function convexRun(name, args) {
  const dev = process.argv.includes('--dev');
  if (!dev) process.loadEnvFile(fileURLToPath(new URL('../.env.production', import.meta.url)));
  // No shell in between, so this works the same on Windows.
  const { status } = spawnSync(
    process.execPath,
    [cli, 'run', ...(dev ? [] : ['--prod']), name, JSON.stringify(args)],
    { stdio: ['ignore', 'ignore', 'inherit'] },
  );
  if (status !== 0) process.exit(status ?? 1);
}
