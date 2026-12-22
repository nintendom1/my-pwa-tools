# my-pwa-tools

Preact + Vite + TypeScript PWA hosting small client-side tools, deployed to GitHub Pages.

## Commands

- `npm run dev` / `build` / `preview`
- `npm test` (Vitest, must stay fast), `npm run lint`, `npm run typecheck`
- `npm run inspect` runs Playwright against the build and writes screenshots to `.inspect/` (inspection only, no visual tests)
- Playwright scripts (`npm run inspect`, `scripts/renpy/inspect-renpy.ts`) are long-running local verification: never add them to GitHub workflows or the deploy flow. CI stays lint, typecheck, unit tests and build.

## Layout

- `src/shell/` app shell: header, menu, router, settings
- `src/motion/` motion primitives shared by the shell and the Branding tool (`docs/motion.md`)
- `src/tools/registry.ts` list of tools; each tool lives in `src/tools/<id>/` and is lazy-loaded
- `docs/` read `tool-guidelines.md` before adding or changing a tool

## Rules

- Tools must be PWA-compatible: standard web APIs only, nothing device specific (`docs/tool-guidelines.md`).
- Commit and PR titles use a conventional prefix with no scope: `feat: add export`, not `feat(tool): ...`.
  Types: feat, fix, docs, chore, refactor, test, ci, build, perf, style.
- Commit bodies and PR descriptions start with:
  ```
  Before, [explain how the user interacted with stuff before]
  Now, [Talk about the impact]

  ## Summary
  [Bullet points on implementation changes]

  ## Testing
  [how it was tested if any]
  ```
- Tests: whole suite under 30 seconds (currently a few seconds). Write a few high-impact tests (pure logic, regressions, user-visible behavior), not many low-value ones.
- Never commit secrets, agent session links, the owner's real name or personal email. Use the GitHub username `nintendom1`. Gitleaks and the identity hook enforce this; never edit `.gitleaks.local.toml`.
