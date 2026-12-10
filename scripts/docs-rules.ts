// Regenerates docs/disk-analyzer/rules.md. Usage: npm run docs:rules
import { writeFileSync } from 'node:fs';
import { renderRulesDoc } from '../src/tools/disk-analyzer/detect/rulesDoc';

writeFileSync('docs/disk-analyzer/rules.md', renderRulesDoc());
console.log('wrote docs/disk-analyzer/rules.md');
