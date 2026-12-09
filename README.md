# my-pwa-tools

Small, private, offline-first tools that run in any browser and install like an app: no accounts, no servers, your files never leave your device.

## Tools

None yet. The app shell is in place and tools are added one at a time.

## Develop

```sh
npm install      # also installs git hooks (lefthook)
npm run dev
```

Requires Node 22+ and [gitleaks](https://github.com/gitleaks/gitleaks) (`winget install gitleaks` or `brew install gitleaks`).

Private leak protection: copy `.gitleaks.local.toml.example` to `.gitleaks.local.toml` (gitignored) and add your own name/email patterns. Optionally store the same regexes (one per line) in a `PRIVATE_PATTERNS` repository secret for CI. In GitHub settings enable "Keep my email private" and "Block command line pushes that expose my email".

## Licence

Copyright (c) 2026 nintendom1. All rights reserved. No licence is granted to copy, modify or redistribute this code.

## Third-party

The libraries shipped with the app and their licences are listed in [public/THIRD_PARTY_NOTICES.txt](public/THIRD_PARTY_NOTICES.txt) (also served at `/THIRD_PARTY_NOTICES.txt`).

## Docs

- [Tool guidelines](docs/tool-guidelines.md): the PWA-compatibility contract for every tool
- [Architecture](docs/architecture.md)
- [CLAUDE.md](CLAUDE.md): conventions for agents and contributors

Deploys to GitHub Pages from `main` (Settings → Pages → Source: GitHub Actions).
