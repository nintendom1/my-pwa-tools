# Known limitations

- **Logical sizes only.** Browsers don't expose allocated size, hard links, sparse files or cloud-placeholder state, so duplicate savings and some sizes are marked approximate (≈). The scanned total is not the drive size or free space. Drive capacity can only come from an imported helper report (schema `disk-analyzer-helper/1`); no helper ships.
- **Browser folder access.** File System Access (Chromium desktop) is required for remembered folders and one-click rescans; other browsers use `<input webkitdirectory>` and must re-pick each time. Chromium refuses some system folders (including `AppData` and the drive root), so those must be scanned through a subfolder or a future helper. Whether the API follows Windows junctions and symlinks was **not verified** in the build environment: the scanner guards against loops either way, and affected folders are marked approximate.
- **Paths are root-relative.** Browsers don't reveal absolute paths, so findings show the chosen folder's name followed by the relative path.
- **Resume works within a session only.** A cancelled scan can be resumed until the tab closes.
- **History** lists files of 256 KB or more individually; smaller files count toward their folder totals.
- **Ollama** per-model sizes aren't computed; the store is reported as a whole.
- **Mobile.** Scanning needs a desktop browser; a notice is shown on touch devices without the API. The demo, saved reports, review and exports work on small viewports. This deliberately deviates from the repo guideline that every tool is fully usable on mobile.
- **Agent control** (`docs/mcp.md`) is local-dev only. Scan results returned to an agent are sent to its AI model.
- **Read-only by design.** There is no delete, move or rename. A future deletion feature would need explicit confirmation, immediate revalidation, Recycle Bin disclosure and parent-folder safeguards.
