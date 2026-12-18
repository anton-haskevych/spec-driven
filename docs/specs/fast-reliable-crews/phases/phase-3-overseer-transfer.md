---
---

# Phase 3 — Transfer control with the unfinished work

**Goal:** A fresh chat can resume an idle crew or take over on explicit instruction, with decisions and limits intact.

**Outcome:** A fresh chat can resume an idle crew or take over on explicit instruction, with decisions and limits intact. Medium effort and high risk if two chats can still act.

**Files to touch:**
- `skills/spec/tools/crew/overseer.ts`
- `skills/spec/tools/crew/run-state.ts`
- `skills/spec/tools/crew/wait-project.ts`
- `skills/spec/tools/commands/crew/overseer.ts`
- `skills/spec/tools/commands/crew/tick.ts`
- `skills/spec/tools/commands/crew/launch.ts`
- `skills/spec/tools/commands/crew/wait.ts`
- `skills/spec/tools/commands/crew/controller.ts`
- `skills/spec/tools/commands/phase/overseer-notice.ts`
- `skills/spec/tools/runtime/codex/ordinary-crew.ts`
- `skills/spec/tools/runtime/codex/desktop-caller.ts`
- `skills/spec/tools/runtime/claude/crew.ts`
- `skills/spec/tools/commands/question/answer.ts`
- `skills/spec/tools/commands/ship.ts`
- `skills/spec/tools/tests/crew-overseer.test.ts`
- `skills/spec/tools/tests/crew-overseer-command.test.ts`
- `skills/spec/tools/tests/crew-tick.git.test.ts`
- `skills/spec/tools/tests/desktop-caller.test.ts`
- `skills/spec/tools/tests/crew-route.test.ts`
- `skills/spec/oversee-crew.md`
- `skills/spec/crew-brief.md`
- `skills/spec/tools/crew/scope.ts`
- `skills/spec/tools/commands/crew/tick-ports.ts`
- `skills/spec/tools/plan/record-send.ts`
- `skills/spec/tools/record/outbox.ts`

## Implementation guidance

Race named start against a board reservation before placement and after an uncertain send. Test explicit resume with both run files present. Prove a displaced tick leaves PR records and branch mode unchanged, including a queued controller change flushed later by another command. Verify independent writes still work.

Use [controller transfer](../technical.md#controller-transfer). Prove an active root in the expected checkout. Track the intended prior holder through a conditional transfer. Keep read-only discovery separate from mutating start. The normal route must reach the transfer decision without stopping at the old display message. Avoid making tick an implicit takeover.

Separate new branch setup from transfer of an existing run. Exercise takeover after the integrated PR has merged and F or G remains open. Reuse the existing PR identities and branches without calling new-run setup, resetting the runner or clearing the outstanding work. Preserve paused state on transfer.

Use two distinct roots in the fixture. Change the owner while a tick is preparing and while it waits. A stale confirmation, pre-transfer wait or late answer must not rearm the predecessor. Verify unrelated independent work and independent board operations still run. Include a missing Desktop session, parked Claude successor, active prior root, incompatible installation and unreachable history.

Read the [brief](../product-brief.md), [incident evidence](../research/2026-12-18-wave-1-crew-evidence.md) and [fixture map](../research/2026-12-18-craft-reuse.md). Use the current code and the [technical contract](../technical.md) to verify the relevant behavior. Work one board task at a time with a failing case, the smallest change and the project’s per-commit checks.

## Deliverables

The tasks are on the board: `phase tick fast-reliable-crews 3 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

Do not require an archive, a message to the predecessor or a version-specific workaround. Collect a direct handoff when requested and permitted. Preserve paused state. Explicit force is authority to change the controller only.
