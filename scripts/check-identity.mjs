// Fails when commit author/committer emails are personal-mail addresses or match private patterns.
// Modes: --current (identity git would use now), --unpushed (commits not on the remote), --range <a..b>
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const PERSONAL_DOMAINS =
  /@(?:gmail|googlemail|outlook|hotmail|live|yahoo|icloud|me|proton|protonmail)\.(?:com|me)$/i;
const ALLOWED = [
  /@users\.noreply\.github\.com$/i,
  /^noreply@github\.com$/i,
  /^noreply@anthropic\.com$/i,
  /\[bot\]/i,
];

export function privatePatterns(env = process.env, localToml = '.gitleaks.local.toml') {
  const patterns = [];
  if (env.PRIVATE_PATTERNS) patterns.push(...env.PRIVATE_PATTERNS.split(/\r?\n/).filter(Boolean));
  if (existsSync(localToml)) {
    for (const m of readFileSync(localToml, 'utf8').matchAll(/regex\s*=\s*'''(.+?)'''/g)) {
      if (m[1]) patterns.push(m[1]);
    }
  }
  return patterns.map((p, i) => {
    try {
      // gitleaks (Go) allows a leading (?i); JS expresses it with the flag we already pass.
      return new RegExp(p.replace(/^\(\?i\)/, ''), 'i');
    } catch {
      // Never echo the pattern: it is private.
      throw new Error(`identity: private pattern #${i + 1} is not a valid JS regular expression`);
    }
  });
}

/** Returns a reason string if the identity is not allowed, otherwise null. */
export function violation(name, email, extra = []) {
  if (ALLOWED.some((re) => re.test(email) || re.test(name))) return null;
  if (PERSONAL_DOMAINS.test(email)) return `personal-mail address <${email}>`;
  if (extra.some((re) => re.test(email) || re.test(name))) return 'matches a private pattern';
  return null;
}

const git = (...args) =>
  execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();

function identities(mode, range) {
  if (mode === '--current') {
    return ['GIT_AUTHOR_IDENT', 'GIT_COMMITTER_IDENT'].map((v) => {
      const m = git('var', v).match(/^(.*) <(.*)> \d+ [+-]\d{4}$/);
      return { ref: v, name: m?.[1] ?? '', email: m?.[2] ?? '' };
    });
  }
  let spec = range;
  if (mode === '--unpushed') {
    try {
      spec = `${git('rev-parse', '--abbrev-ref', '@{push}')}..HEAD`;
    } catch {
      spec = 'HEAD'; // no upstream yet: check everything reachable
    }
  }
  try {
    const out = git('log', '--format=%h%x09%an%x09%ae%x09%cn%x09%ce', spec);
    return out
      .split('\n')
      .filter(Boolean)
      .flatMap((line) => {
        const [h, an, ae, cn, ce] = line.split('\t');
        return [
          { ref: h, name: an ?? '', email: ae ?? '' },
          { ref: h, name: cn ?? '', email: ce ?? '' },
        ];
      });
  } catch {
    return []; // empty repo
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [mode = '--current', range] = process.argv.slice(2);
  const extra = privatePatterns();
  const bad = identities(mode, range)
    .map((i) => ({ ...i, why: violation(i.name, i.email, extra) }))
    .filter((i) => i.why);
  if (bad.length) {
    for (const b of bad) console.error(`identity: ${b.ref}: ${b.why}`);
    console.error(
      'Use your GitHub noreply address: git config user.email <id>+<user>@users.noreply.github.com',
    );
    process.exit(1);
  }
}
