export default {
  extends: ['@commitlint/config-conventional'],
  rules: {
    // No scopes: "feat: add export", never "feat(tool): add export".
    'scope-empty': [2, 'always'],
    'type-enum': [
      2,
      'always',
      ['feat', 'fix', 'docs', 'chore', 'refactor', 'test', 'ci', 'build', 'perf', 'style'],
    ],
    // Bodies use the Before/Now/Summary/Testing template, which has long lines and headings.
    'body-max-line-length': [0],
    'body-leading-blank': [0],
  },
};
