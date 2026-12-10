# Adding, changing or removing a category

Categories are hardcoded on purpose, one file each, so a change touches one file plus one line.

## Add

1. Copy a similar file in `src/tools/disk-analyzer/detect/categories/` (for example `shader-cache.ts`) to `<new-id>.ts`.
2. Fill in `id` (stable: it is stored in decisions and exports), `group`, `label`, `description`, `defaultVerdict`.
3. Add rules. Use the declarative matchers from `detect/match.ts` (`dirNamed`, `fileNamed`, `nameMatches`, `ext`, `containsExt`, `hasChild`, `hasMarker`, `underPath`, `olderThan`, `largerThan`, `all`/`any`/`not`). Require **structural evidence**, not just a name. Always give `evidence`, `cleanup`, `recovery`, and pick `confidence`, `risk` and `recoverability` separately.
4. Add `examples`: at least one positive and one negative fixture, and the negative must include a misleading name (a look-alike folder without the evidence).
5. Add one line to `detect/categories/index.ts`.
6. `npm test` (the generic table-driven test covers the new category from its examples) and `npm run docs:rules`.

## Remove

Delete the file and its line in `index.ts`, run `npm run typecheck` and `npm run docs:rules`. Saved decisions for the removed category stay in the database, are hidden, and reappear if the category returns.

## Change behaviour

Bump the rule's `version`. Findings store `ruleId@version`.

User-defined rules (Settings → Custom rules) use the same matcher schema as JSON and attach to an existing category.
