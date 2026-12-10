# Disk Analyzer

A local-first, **read-only** tool that helps you find disk space you can reclaim. It combines a WizTree-style storage explorer, Kondo-style developer-artifact detection and Czkawka-style duplicate finding. Everything runs in your browser: no backend, no accounts, no analytics. Filenames, paths, hashes and results never leave the device, and the tool never deletes, moves, renames or edits a file. Its output is a **cleanup plan** you carry out yourself.

## Using it

1. Open **Disk Analyzer** from the tool drawer.
2. **Add folder** (desktop Chromium: File System Access; other browsers use a folder picker fallback with no remembered folders or rescans) or **Try demo data** for a clearly labelled synthetic drive.
3. Start on **Opportunities**: what to delete, grouped as _Safe_, _Probably safe_, _Your call_ (and _Keep_, which is never offered).
4. Open any item for why it was detected, what happens if it is removed, and copyable cleanup and recovery instructions.
5. Select items (checkbox, `x`, bulk select by rule). **Review** shows a de-duplicated savings total and exports a printable checklist, copyable commands, JSON or CSV.
6. **Explorer** (treemap, folder tree, largest files and folders, by extension and category), **History** (compare scans) and **Settings** (thresholds, exclusions, protected paths, custom rules, import/export, erase all).

Sizes are **logical** file sizes seen by the browser. They are not allocated disk space, and the scanned total is never presented as drive capacity.

## Develop

```
npm run dev          # http://localhost:5173/my-pwa-tools/#/tools/disk-analyzer
npm test             # whole suite, a few seconds
npm run typecheck && npm run lint
npm run docs:rules   # regenerate docs/disk-analyzer/rules.md
npm run build        # production build
```

Everything lives in `src/tools/disk-analyzer/`. See [architecture.md](architecture.md), [rules.md](rules.md), [adding-a-category.md](adding-a-category.md), [limitations.md](limitations.md) and [THIRD_PARTY.md](THIRD_PARTY.md).
