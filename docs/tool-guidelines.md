# Tool guidelines

Every tool in this repo must be a **PWA-compatible web tool**: it has to work the same in any modern browser, installed or not. Nothing may require a specific device, OS or native wrapper.

A tool must:

- use standard web APIs only. Device or browser specific APIs (e.g. Web Share, File System Access) are allowed only if feature-detected with a working fallback
- work offline after the first load
- process data on the device; no accounts, no uploads to servers
- be lazy-loaded through `src/tools/registry.ts` so it costs nothing until opened
- work on touch and mouse, mobile and desktop widths, and respect safe-area insets and `prefers-reduced-motion`
- mark areas that handle their own drags (canvases, sliders, pan/zoom) with `data-gesture="capture"` so the global swipe-to-open-drawer gesture doesn't fight them
- never rely on hover alone: anything shown on hover must also be reachable on touch (for example `@media (hover: none)`)
- keep unit tests fast and focused on pure logic (see `CLAUDE.md`)

To add a tool: create `src/tools/<id>/index.tsx` (default-export a component) and add an entry to the registry.

## Agent commands (optional)

To let an AI agent drive a tool, add an `agent.ts` and register it (see `docs/mcp.md`). Change data first; change what the user sees only through `reveal()`.
