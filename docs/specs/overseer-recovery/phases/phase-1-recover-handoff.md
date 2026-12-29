---
work: code
code: true
---

# Phase 1 · Recover a delayed handoff

**Goal:** Follow a pending completion through direct continuation and requested release until the outcome is known or a specific decision is needed.

**Outcome:** The overseer picks up a delayed handoff without another request. A short wait can delay that handoff while other eligible work continues. A conflicting result stays protected.

**Files to touch:**

Under `skills/spec/tools/` start with `crew/worker-progress.ts`, `commands/crew/continue.ts`, `commands/crew/ship-crew.ts` and `commands/crew/advance-release.ts`. Use `close/board.ts` for attribution. Extend `tests/release-contents.git.test.ts` and the closest existing unit cases for the decisions that change. Follow requested releases through `commands/crew/tick-release.ts` and `commands/crew/crew-board.ts`. Extend the existing requested-release fixture for the failed and partial save cases.

Under `skills/` align `spec-oversee-crew/SKILL.md`, `spec/SKILL.md`, `spec/native-entry.md`, `spec/capabilities.md`, `spec/oversee-crew.md` and `spec/references/crew/one-spec.md`.

## Implementation guidance

Start from the [observed order of events](../research/2026-12-27-wave-1-recovery.md). In an isolated fixture, delay one ordinary task completion after the previous shared PR merged. Exercise the actual caller while the change is pending. Prove the test sees the pending state before allowing a send. The [fixture map](../research/2026-12-27-craft-crew.md) explains which helpers flush automatically.

Follow [the recovery contract](../technical.md#2-follow-an-outstanding-change). Keep the affected work on hold while the overseer checks the original evidence. Never turn the absence of an unsent row into evidence of success. Compare both callers on the same held result. Check a rejected change, a pause and a takeover during the wait. Reuse existing lost-response coverage. Mix a self-wait with an unsupported change in both orders. Exercise a surviving predecessor after a failed save and an unreadable lookup. Assert which choices the scheduler makes after a partial write, including a failed refresh.

Make the action table useful from both host entries. Exercise a recoverable startup problem and a genuine stop. For one failed worker, protect uncertain sends and keep independent work eligible. Use the delayed starting state of the [behavioral replay](../technical.md#verification) before handing off.

## Deliverables

The tasks are on the board: `phase tick overseer-recovery 1 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

Run the focused changed unit cases and `bun test ./skills/spec/tools/tests/release-contents.git.test.ts` for the sender and branch boundary. Run the changed caller case in `bun test ./skills/spec/tools/tests/release-requested.git.test.ts` for PR recording and scheduler refresh. Keep the test origin local. Hand the next worker the observed wait, success and stop results plus any limits of the replay. Preserve the approved brief and retained worker evidence.
