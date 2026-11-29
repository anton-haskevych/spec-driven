---
needs: [3, 4, 5]
pr: A
---

# Phase 7 — Move parseJson from pr/ to core/

**Goal:** `parseJson` lives in `core/`, and no module outside the PR tools imports it from `pr/`.

**Outcome:** Code outside the PR tools stops reaching into pr/ for plain JSON parsing: parseJson lives in core/, where every module looks for shared helpers. Nothing changes for users; the risk is a missed importer, and typecheck catches that.

**Files to touch:**
- `skills/spec/tools/pr/gh-records.ts` (where it lives today)
- `skills/spec/tools/core/` (its new home)
- every importer: `rg -l parseJson skills/spec/tools` (17 files on 2026-11-28, more after phases 2-5)
- frozen test fixtures that name the old path

## Implementation guidance

Anton, 2026-11-28, on phase 6 deferring this as "15 importers, too wide for this phase": "that is legit. We need to do this: an investment into the future of the codebase, and that's one of the examples of the code smells that should be resolved."

It runs last in lane A, so it repoints the importers phases 2-5 add too. Move it in one commit and leave no re-export shim in `pr/`. Fixtures that are frozen on purpose get the new path in the same commit.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
