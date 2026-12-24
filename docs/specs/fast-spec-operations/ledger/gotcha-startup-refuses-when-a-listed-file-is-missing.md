---
kind: gotcha
applies-to: [general, load-bearing]
created: 2026-12-22T16:24:35-08:00
---

# The startup check follows imports, so only files nobody imports need listing

`runtime/package/candidate.ts` refuses to start Codex commands and automatic crew starts when a packaged file is missing. Since phase 1 it finds modules by scanning every packaged file's relative imports (`imports.ts` beside it). `REQUIRED` names only what no module imports: entries, hooks, instructions, manifests.

Delete a module and its importers and nothing else needs an edit. Add or delete an entry, a hook or an instruction file and `REQUIRED` and `knip.jsonc` change with it. `verify` runs the check itself. `codex-recovery-assets.test.ts` compares the scan with Bun's graph and Knip's entries with the registered hooks.
