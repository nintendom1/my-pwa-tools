# Architecture

- **Stack:** Vite, Preact, TypeScript, `vite-plugin-pwa` (Workbox). Base path `/my-pwa-tools/` (override with `BASE_PATH`).
- **Shell (`src/shell/`):** a header naming the current tool, and the tool list. Under 1024px the list is a glass menu that opens from the header button or a horizontal swipe anywhere; from 1024px it is a pinned, collapsible sidebar. Settings lives at the bottom of the list and is saved in `localStorage`. Motion and loading are described in [motion.md](motion.md).
- **Routing:** hash routes (`#/tools/<id>`, `#/settings`) so GitHub Pages never 404s on refresh. The old tool stays on screen until the new one is ready, and the load can be cancelled.
- **State:** `@preact/signals`. Collage autosaves to IndexedDB via `idb-keyval`.
- **Gesture rule:** the global swipe ignores any element inside `[data-gesture="capture"]`, except a 20px strip at the left edge, which always opens the menu.
- **Collage export:** rendered at 300 dpi on a canvas from the original photos, encoded as sRGB JPEG, kept under 5 MB by lowering quality, JFIF density patched to 300 dpi, then downloaded as a file.
- **Collage interactions:** a drag in a slot reframes the photo; holding for 700 ms (`LIFT_MS` in `ui/lift.ts`) lifts it so it can be dropped on another slot to swap or on an empty slot to move to the end. Desktop also has a grip handle that lifts immediately. Files dragged in from outside the browser, and pasted images, are handled in `ui/useExternalDrop.ts` (drop anywhere appends; one file on a filled slot replaces it).
- **Undo/redo:** `history.ts` keeps up to 20 snapshots of the photo list. Snapshots are references (state is replaced immutably), so no photo data is copied; removed photos' previews are regenerated from their blob on undo.
- **Preview drawing:** redraws are coalesced to one per animation frame.
- **HEIC input:** the browser's own decoder is tried first (Safari and iOS decode HEIC natively, so they download nothing extra). Only if that fails and the file header is a HEIC/HEIF `ftyp` brand does `heic/heic.ts` convert it to a 0.95-quality JPEG with libheif (WebAssembly) in a worker. The decoder (~2 MB) is excluded from the service-worker precache and cached the first time it is used, so HEIC then works offline. The converted JPEG is what gets stored and exported.
