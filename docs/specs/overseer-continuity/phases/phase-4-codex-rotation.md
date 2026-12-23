# Phase 4 · Rotate Codex overseers automatically

**Goal:** Connect the ordinary Codex controller to the shared decision and prove a usable fresh thread.

**Outcome:** Codex starts a fresh overseer and links to it before the old conversation fills up. The new chat takes a moment to open, and an unverified start leaves the original work protected.

**Files to touch** (relative to `skills/spec/tools/`, including new modules where needed)

- `runtime/codex/ordinary-crew.ts`
- `runtime/codex/native-crew.ts`
- `runtime/codex/overseer-launch.ts`
- `runtime/codex/worker-start-native.ts`
- `runtime/codex/desktop-caller.ts`
- `hooks/codex.ts`
- `hooks/codex-state.ts`
- `tests/codex-hooks.test.ts`
- `tests/worker-start-native.test.ts`
- `tests/crew-native-host.test.ts`

## Implementation guidance

Follow [the current baseline](../technical.md#implementation-baseline) and [host contract](../technical.md#5-host-contracts-and-evidence). Start with a controller that never calls apply_patch. Exercise ordinary Desktop and daemon observations independently. Detect the latest root input including a long result between samples. Use existing trusted events and ordinary boundary reads where possible. If manifest changes are necessary, this lane owns repository `codex-hooks/hooks.json` and `skills/spec/native-entry.md`. Coordinate the existing hook trust procedure before shipping.

Start an independent empty thread in the same checkout. Reuse Codex root creation and first-input readback without worker reservation semantics. Preserve the thread ID before submitting the standard skill request. Test lost turn replies plus later steering, a failed first turn, and a paused destination. Link the actual thread and require owner and outcome evidence.

## Deliverables

The tasks are on the board: `phase tick overseer-continuity 4 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

The [wave 1 pilot test](../research/2026-12-21-wave-1-crew-lifecycle.md#detection) is historical. Use the installed ordinary route for release evidence. No edits to the Claude launcher.
