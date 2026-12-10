import { defineCategory } from '../defineCategory';
import { all, hasChildFile, isDir } from '../match';

export default defineCategory({
  id: 'virtualenv',
  group: 'dev',
  label: 'Virtual environments',
  description: 'Python virtual environments, recreated from a requirements file.',
  defaultVerdict: 'probably',
  rules: [
    {
      id: 'pyvenv',
      version: 1,
      match: all(isDir, hasChildFile('pyvenv.cfg')),
      evidence: ['Contains pyvenv.cfg (created by python -m venv / virtualenv)'],
      lockfiles: [
        'requirements.txt',
        'requirements.lock',
        'poetry.lock',
        'uv.lock',
        'Pipfile.lock',
      ],
      confidence: 'high',
      risk: 'conditional',
      recoverability: 'rebuildable',
      ecosystem: 'Python',
      explanation:
        'A Python virtual environment. Safe to recreate only if you can reinstall its packages (a requirements or lock file helps, but may not pin everything).',
      cleanup: 'Delete the environment folder (deactivate it and close terminals using it first).',
      recovery: 'py -m venv <folder>  &&  <folder>\\Scripts\\pip install -r requirements.txt',
      activityAware: true,
    },
  ],
  examples: {
    positive: [
      {
        tree: {
          'app/.venv/pyvenv.cfg': 100,
          'app/.venv/Lib/site-packages/x.py': 5000,
          'app/requirements.txt': 50,
        },
        expect: 'root/app/.venv',
        verdict: 'probably',
      },
    ],
    negative: [{ tree: { 'app/venv-notes/readme.txt': 10 } }],
  },
});
