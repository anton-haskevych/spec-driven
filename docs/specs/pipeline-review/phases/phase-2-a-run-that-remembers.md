# Phase 2 — The review remembers

**Goal:** A run keeps what was read, decided and left, on this computer only, and the next one starts where it stopped.

**Outcome:** A review can stop and go on in a new session, the next one only reads what is new, and private messages never leave your computer.

**Files to touch:**
- skills/spec/tools/pipeline/ (new: run folder, state, rules/)
- skills/spec/tools/commands/pipeline.ts (new), skills/spec/tools/dispatch.ts
- skills/spec/tools/runtime/write-guard.ts → onlyLooks

## Implementation guidance

Files, not the hub: agents write them directly, and a damaged hub must not cost a run. The folder is outside every repository on purpose. Keep the counting pure. `check` has to be hard to please: in December a list made from a selection looked complete.

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
