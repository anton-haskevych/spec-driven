# Phase 4 — Load special procedures only when needed

**Goal:** Move conditional details behind clear triggers and preserve every applicable step.

**Outcome:** Local crews, authors and individual workers can skip unrelated instructions while retaining their own recovery paths.

**Files to touch:**
- skills/spec/{SKILL,oversee-crew,execute,review,native-entry}.md and new skills/spec/references/ files
- skills/spec/tools/runtime/package/candidate.ts
- skills/spec/tools/tests/{workflow-parity,skill-wiring,skill-send-wiring,codex-candidate}.test.ts

## Implementation guidance

Keep short entry rules and common operating duties visible. Move one-spec and cloud detail, startup versus succession, and rotation mechanics behind their triggers. A paused crew stays paused. A late successor stops. Preserve the instruction to continue supervising until rotation is confirmed. Do not make a new crew read the entire recovery manual.

Separate assigned-worker and PR-gate procedures from ordinary execution. Keep the review lead's duty to obtain five reports visible and defer the five full prompts to delegation. Preserve overrides, output contract and the existing check that prompt roles match bindings. Extract bulky shared authoring or publication reference sections only with their callers and stops. Refresh every cross-link and update checks that currently read the old locations. Follow one common path and its exceptional counterpart for each extraction.

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
