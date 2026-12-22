// Creates a board whose categories are the lines on standard input, for example:
//   printf 'Web\nPhone\n' | node scripts/seed-board.mjs "Demo board"
import { readFileSync } from 'node:fs';
import { convexRun } from './convex-run.mjs';

const name = process.argv.slice(2).find((arg) => !arg.startsWith('--'));
if (!name || process.stdin.isTTY) {
  console.error('Usage: <list of categories> | node scripts/seed-board.mjs "Board name" [--dev]');
  process.exit(1);
}
const lines = readFileSync(0, 'utf8').split('\n');
const categories = [...new Set(lines.map((line) => line.trim()).filter(Boolean))];
convexRun('seed:board', { name, categories });
console.log(`Created "${name}" with ${categories.length} categories.`);
