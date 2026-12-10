# Disk Analyzer architecture

```
fs/       read-only directory sources: FSA (fsaSource), <input webkitdirectory> (via fileListDir), in-memory (tests + demo)
scan/     scanner (bounded concurrency, cycle guard, abort/resume) → tree/aggregate → analyze pipeline; scan.worker + client
detect/   pure rule engine: match.ts (declarative matchers), categories/* (one file per category), engine, overlap, verdict, probes, enrich, inactivity, customRules
dupes/    size → partial xxhash64 → full streaming BLAKE3 (hash-wasm), revalidate
db/       Dexie (roots, scans, dirs, files, findings, decisions, prefs), history diff, reports (JSON/CSV/plan), helper-report adapter
state.ts  signals; actions.ts is the only place state changes (scan, decisions with undo, exports)
ui/       Preact views, virtualised table, ECharts treemap (lazy chunk), tool-scoped CSS on the repo tokens
demo/     deterministic synthetic drive used by "Try demo data" and tests
```

## Flow

`scanner` walks a `FsDir` (never reading contents except small header ranges) and yields directory/file records. `analyze` aggregates sizes bottom-up, runs `detect` (rules evaluated per directory/file with ancestors' markers in scope), runs `enrich` probes (zip central directory, GGUF/safetensors headers, `.git/logs/HEAD`), adds inactivity and duplicate findings, and finalizes overlap handling. The result is a `Snapshot` stored in IndexedDB (not for demo data). The scan runs in a worker; handles and `File` objects are structured-cloned to it.

## Key decisions

- **Confidence ≠ risk.** Findings carry both plus recoverability; `verdict.ts` maps them to _Safe / Probably safe / Your call / Keep_. Docker/WSL disks are high confidence and **Keep**.
- **A name alone is never enough.** `node_modules` needs a manifest; `CacheClip` needs Resolve cache files. A bare name gives low confidence and "manual review".
- **Confident matches own their subtree.** Only protected rules run inside a high-confidence finding; contained findings are marked `nestedIn`, totals count top-level findings only, and `selectionSavings` collapses overlaps and refuses folders containing protected items.
- **Link/junction safety.** Directories whose name repeats an ancestor's are compared with `isSameEntry`; loops are not followed and the affected sizes are marked uncertain (≈).
- **Active projects** (changed within 14 days) downgrade low-risk artifacts to conditional.
- **History** reports observed logical-size change only, never "verified reclamation".
- **Read-only is enforced by a test** (`safety.test.ts` greps the tool for destructive FSA calls, uploads and `eval`).
- **Privacy:** no network calls. Bundles are local (ECharts and hash-wasm are tree-shaken npm packages, not CDNs).
