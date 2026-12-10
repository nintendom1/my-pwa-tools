import { defineCategory, type RuleDef } from '../defineCategory';
import {
  all,
  any,
  dirNamed,
  ext,
  fileNamed,
  hasChild,
  hasChildFile,
  isDir,
  isFile,
  largerThan,
  nameMatches,
  not,
  underPath,
} from '../match';

const keep = (
  r: Omit<RuleDef, 'version' | 'confidence' | 'risk' | 'recoverability' | 'cleanup' | 'recovery'> &
    Partial<RuleDef>,
): RuleDef => ({
  version: 1,
  confidence: 'high',
  risk: 'protected',
  recoverability: 'irreplaceable',
  reclaimFraction: 0,
  cleanup: 'Not offered for cleanup.',
  recovery: 'Not applicable: protected.',
  ...r,
});

export default defineCategory({
  id: 'protected',
  group: 'protected',
  label: 'Protected',
  description:
    'Data the analyzer never offers for cleanup: source history, credentials, databases, profiles, VM disks, saves.',
  defaultVerdict: 'keep',
  rules: [
    keep({
      id: 'git-history',
      match: all(isDir, dirNamed('.git', '.hg', '.svn')),
      evidence: ['Version-control history folder'],
      explanation:
        'Repository history. Deleting it can permanently lose commits that exist nowhere else.',
    }),
    keep({
      id: 'git-worktree',
      match: all(isDir, hasChildFile('.git')),
      evidence: ['Contains a .git pointer file: a git worktree checkout'],
      explanation:
        'A git worktree: its source files may hold uncommitted work. Only generated folders inside it (node_modules, build output) are offered separately.',
    }),
    keep({
      id: 'credentials-dirs',
      match: all(isDir, dirNamed('.ssh', '.aws', '.gnupg', '.kube', '.azure', '.docker')),
      evidence: ['Well-known credentials / configuration folder'],
      explanation: 'Holds keys, tokens or cluster access. Never a cleanup candidate.',
    }),
    keep({
      id: 'credentials-files',
      on: 'file',
      match: all(
        isFile,
        any(
          fileNamed(
            '*.pem',
            '*.pfx',
            '*.p12',
            '*.kdbx',
            'id_rsa*',
            'id_ed25519*',
            '.env',
            '.env.*',
            '.netrc',
            '.npmrc',
            'credentials*.json',
          ),
          nameMatches('^(client_secret|service[-_]account).*\\.json$'),
        ),
      ),
      evidence: ['File name matches a credentials / secret pattern'],
      explanation: 'May contain passwords, keys or tokens.',
    }),
    keep({
      id: 'os-directories',
      match: all(
        isDir,
        any(
          all(dirNamed('Windows'), hasChild('System32')),
          dirNamed('Program Files', 'Program Files (x86)', 'System Volume Information'),
        ),
      ),
      evidence: ['Operating-system or installed-programs folder'],
      explanation: 'Operating system files. Removing them can make Windows unbootable.',
    }),
    keep({
      id: 'browser-profile',
      match: underPath(
        '(^|/)(Google/Chrome|Microsoft/Edge|BraveSoftware/Brave-Browser|Vivaldi)/User Data/(Default|Profile \\d+)$|(^|/)Mozilla/Firefox/Profiles/[^/]+$',
      ),
      evidence: ['Browser profile folder (logins, history, extensions, settings)'],
      explanation:
        'A browser profile. Its cache sub-folders are listed separately; the profile itself is not.',
    }),
    keep({
      id: 'app-databases',
      on: 'file',
      match: all(
        isFile,
        ext('.sqlite', '.sqlite3', '.db', '.mdb', '.accdb', '.mdf', '.ldf'),
        largerThan(1024 * 1024),
        not(nameMatches('^(thumbcache|iconcache)_')),
      ),
      evidence: ['Database file'],
      explanation: 'An application database. Deleting it can destroy that app’s data.',
    }),
    keep({
      id: 'vm-disks',
      on: 'file',
      match: all(isFile, ext('.vhdx', '.vhd', '.vmdk', '.vdi', '.qcow2')),
      evidence: ['Virtual disk image (Docker Desktop, WSL, VirtualBox, VMware…)'],
      explanation:
        'A virtual disk holding an entire machine, Docker data or a WSL distribution. Deleting it directly destroys everything inside. Use the official tool to shrink or remove it.',
      cleanup:
        'Docker: docker system prune.  WSL: wsl --unregister <distro> (destroys it) or optimize the disk with Optimize-VHD.',
    }),
    keep({
      id: 'game-saves',
      match: all(
        isDir,
        underPath('(^|/)(My Games|Saved Games|Telltale Games|SaveData|savegames?)$'),
      ),
      evidence: ['Game save-data folder'],
      explanation: 'Game saves are personal progress and usually cannot be downloaded again.',
    }),
    keep({
      id: 'sensitive-documents',
      match: all(
        isDir,
        nameMatches('^(medical|health|tax(es)?|legal|passport|insurance|identity|banking)$'),
      ),
      evidence: ['Folder name suggests sensitive personal documents'],
      confidence: 'medium',
      explanation:
        'Folder names such as Medical, Taxes or Legal usually hold records that cannot be replaced.',
    }),
  ],
  examples: {
    positive: [
      {
        tree: { 'proj/.git/HEAD': 20, 'proj/.git/objects/aa/bb': 9000 },
        expect: 'root/proj/.git',
        verdict: 'keep',
      },
      {
        tree: { 'Docker/wsl/data/ext4.vhdx': 90_000_000_000 },
        expect: 'root/Docker/wsl/data/ext4.vhdx',
        verdict: 'keep',
      },
      { tree: { 'home/.ssh/id_ed25519': 400 }, expect: 'root/home/.ssh' },
    ],
    negative: [{ tree: { 'notes/gitlog.txt': 40, 'notes/my.env.example.txt': 10 } }],
  },
});
