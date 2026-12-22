// npm run setup-code: prints a one-time code for adding your first passkey, or a new one after
// losing the last. Only its hash leaves this computer.
import { createHash, randomInt } from 'node:crypto';
import { convexRun } from './convex-run.mjs';

const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // none that look alike
const code = Array.from({ length: 12 }, () => LETTERS[randomInt(LETTERS.length)]).join('');
convexRun('setup:create', { hash: createHash('sha256').update(code).digest('base64url') });
console.log(`\nSetup code: ${code.match(/.{4}/g).join('-')}`);
console.log('Enter it in the app under Settings > Account. It works once, for 15 minutes.\n');
