# Tool guidelines

Every tool in this repo must be a **PWA-compatible web tool**: it has to work the same in any modern browser, installed or not. Nothing may require a specific device, OS or native wrapper.

A tool must:

- use standard web APIs only. Device or browser specific APIs (e.g. Web Share, File System Access) are allowed only if feature-detected with a working fallback
- work offline after the first load
- process data on the device; no accounts, no uploads to servers. The one exception is syncing that the owner turns on by signing in, as Boards does: the tool must work fully without it, and nothing is sent before
- be lazy-loaded through `src/tools/registry.ts` so it costs nothing until opened
- work on touch and mouse, mobile and desktop widths, and respect safe-area insets and `prefers-reduced-motion`
- size itself to the area it gets, never to the window: `@container pane (max-width: …)`, `cqw` and `cqh` instead of `@media`, `vw` and `dvh`, and `--safe-t/r/b/l` instead of `env(safe-area-inset-…)`. On iPhone Duo the shell's menu button sits in a strip beside the camera (`.shell.strip`, `src/shell/strip.ts`)
- expect another tool beside it: check `isFor(usePane(), event)` in handlers on `window` or `document`, and pass `usePane()` to `setImmersive` and its `nav` as the leave guard's `owner`
- mark areas that handle their own drags (canvases, sliders, pan/zoom) with `data-gesture="capture"` so the global swipe-to-open-menu gesture doesn't fight them
- never rely on hover alone: anything shown on hover must also be reachable on touch (for example `@media (hover: none)`)
- consider agent tools if it syncs: what would you ask an agent to do in it? See [agents.md](agents.md)
- keep unit tests fast and focused on pure logic (see `CLAUDE.md`)

To add a tool: create `src/tools/<id>/index.tsx` (default-export a component) and add an entry to the registry. `section: 'fun'` lists it under Fun in the menu instead of Tools; nothing else changes.

The shell header already shows the tool's name, so don't add a page title of your own. If a tool must finish setting up before it is shown, also export `prepare(signal)`; the loading screen stays up until it resolves.

## Fill in the blank: categories and phrases

Each category is one file in `src/tools/fill-in-the-blank/categories/`. No screen code needs to change:

- **Change a list:** edit its `phrases`, one per line, in the order shown. Put the covered part in brackets, anywhere in the line: `'You deserve to be [loved]'`. A question mark right after the covered part goes inside the brackets, so it can't end up on a line of its own. The counter follows the list.
- **Add a category:** copy a file, change its `id`, `name` and `phrases`, and add it to the list in `categories/index.ts`.

`npm test` names any phrase whose brackets are missing, empty or doubled, and fails if two categories share an id.

## Declaring offline needs and stored data

Add an optional `offline` field to the tool's registry entry so the Settings > "Offline and storage" pane can show it:

- `extras`: pieces fetched on first use and not in the precache (`id`, `label`, `cacheName`, `urls()`, optional `approxBytes`). The pane offers "Download now" until each is cached; a tool is only "ready offline" once all are.
- In-tool prompt: `useExtras(toolId, onDone)` and `<ExtrasPrompt extras={...} />` (`src/shell/offline/`) show "<label> not downloaded (~size)" with "Download now" (disabled with an explanation when offline). Show it only where a download changes the outcome (the extra is unreachable offline, or a service worker is active to keep it); never for something that is not in the build.
- `storage`: everything the tool keeps, as `idbKeyPrefixes`, `cacheNames`, `opfsDirs` and `localStorageKeys`. "Clear" deletes exactly these and nothing else, so declare all of it and keep keys under a tool-specific prefix.

If the tool holds state in memory, export `resetState()` from its module: it runs after Clear so autosave does not write the old data back.

Check offline behaviour on a production preview, not `npm run dev` (dev has no service worker): `npm run build && npm run preview`, open it once while online, then go offline and reload.

- A tool that goes full-screen sets `setImmersive` from `src/shell/immersive.ts` and clears it on unmount; the shell then hides the tool header and the other side of a split (the menu button, edge swipe and leave guard stay).
