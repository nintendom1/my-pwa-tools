# Architecture

- **Stack:** Vite, Preact, TypeScript, `vite-plugin-pwa` (Workbox). Base path `/my-pwa-tools/` (override with `BASE_PATH`).
- **Shell (`src/shell/`):** a drawer listing tools. On screens under 1024px it opens with a hamburger button or a horizontal swipe anywhere (`useDrawerGesture.ts`, built on `@use-gesture/vanilla`; release is a `motion` spring that inherits the finger's velocity). From 1024px it is a pinned sidebar. The empty `drawer-footer` is reserved for a future Settings button.
- **Routing:** hash routes (`#/tools/<id>`) so GitHub Pages never 404s on refresh.
- **State:** `@preact/signals`. Collage autosaves to IndexedDB via `idb-keyval`.
- **Gesture rule:** the global swipe ignores any element inside `[data-gesture="capture"]`, except a 20px strip at the left edge, which always opens the drawer.
- **Collage export:** rendered at 300 dpi on a canvas from the original photos, encoded as sRGB JPEG, kept under 5 MB by lowering quality, JFIF density patched to 300 dpi, then shared via the Web Share API (download fallback).
