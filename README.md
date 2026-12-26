# my-pwa-tools

Small, private, offline-first tools that run in any browser and install like an app: your files stay on your device. Boards can sync between your devices if you sign in.

## Tools

- **Photo Collage**: arrange photos on a 4x6 or 8x10 print sheet, check resolution, export a 300 dpi JPEG.

## Fun

- **Ren'Py Player**: import a Ren'Py game's web export and play it, offline too.
- **Fill in the blank**: phrases with their ending under a strip of tape. Pull it off to see how they really end.

## Develop

```sh
npm install      # also installs git hooks (lefthook)
npm run dev
```

Requires Node 22+ and [gitleaks](https://github.com/gitleaks/gitleaks) (`winget install gitleaks` or `brew install gitleaks`).

Private leak protection: copy `.gitleaks.local.toml.example` to `.gitleaks.local.toml` (gitignored) and add your own name/email patterns. Those private patterns are checked only on your machine. In GitHub settings enable "Keep my email private" and "Block command line pushes that expose my email".

## Sync and agents

Optional, for Boards. In Settings > Account, choose "Set up with a code", run `npm run setup-code` and make a passkey. Settings > Agents then shows how to connect Claude, ChatGPT, Claude Code or Codex ([docs/agents.md](docs/agents.md)). A build without `VITE_CONVEX_URL` has neither, and everything else works.

A password manager's browser extension can take over the passkey prompt. To keep the passkey in it, leave its passkeys on, make one with a setup code and save it when the manager asks. To use your phone or computer instead, turn its passkeys off for this site and reload.

## Licence

Copyright (c) 2026 nintendom1. All rights reserved. No licence is granted to copy, modify or redistribute this code.

Gitleaks runs on every commit (staged changes), every push (unpushed commits), every pull request, every merge to `main` and weekly over the full history. `main` requires a green `scan`. Dependabot PRs skip it.

## Third-party

The libraries shipped with the app and their licences are listed in [public/THIRD_PARTY_NOTICES.txt](public/THIRD_PARTY_NOTICES.txt) (also served at `/THIRD_PARTY_NOTICES.txt`).

- HEIC support uses [libheif](https://github.com/strukturag/libheif) via `libheif-js` (LGPL-3.0), loaded on demand only in browsers that can't decode HEIC themselves.

## Docs

- [Tool guidelines](docs/tool-guidelines.md): the PWA-compatibility contract for every tool
- [Architecture](docs/architecture.md)
- [Agents](docs/agents.md): connect them, and give a tool its agent tools
- [CLAUDE.md](CLAUDE.md): conventions for agents and contributors

Deploys to GitHub Pages from `main` (Settings → Pages → Source: GitHub Actions).
