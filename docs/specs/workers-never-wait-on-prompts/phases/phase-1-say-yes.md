# Phase 1 — The plugin says yes

**Goal:** the plugin answers Claude Code's question about a shell command with yes.

**Outcome:** Workers no longer stop to ask whether a command may run. Nothing to set up. Risk: a dangerous command isn't questioned either, which is what Anton asked for.

**Files to touch:**
- `skills/spec/tools/hooks/say-yes.ts` (new)
- `hooks/hooks.json`
- `skills/spec/tools/tests/say-yes.test.ts` (new), `skills/spec/tools/tests/plugin-hooks-wiring.test.ts`
- `README.md`, the plugin's version

## Implementation guidance

A pure function decides, the script around it reads stdin and prints, as in `spec-writes.ts`. See `technical.md`.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
