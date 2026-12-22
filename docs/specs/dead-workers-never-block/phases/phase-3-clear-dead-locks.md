# Phase 3 — Clear dead locks and stopped cleanups

**Goal:** a lock or cleanup record whose process is proven gone clears during normal work, and cleanups cannot hang.

**Outcome:** a cleanup or command stopped halfway no longer freezes a crew · new locks remember who made them · medium risk, a lock is cleared only with proof, otherwise it holds and says why.

**Files to touch:**
- `skills/spec/tools/workspaces/abandoned-lock.ts` (new, takes over `workspaces/pass-writer.ts`), `runtime/legacy-writer.ts`, `workspaces/coordination.ts`, `workspaces/interrupted-launch.ts`, `workspaces/edit-marker.ts`
- `skills/spec/tools/trees/prune-background.ts`, `trees/prune.ts`, `trees/prune-guard.ts`, `trees/uncommitted.ts`
- `skills/spec/tools/claims/crew-lock.ts`
- `skills/spec/tools/crew/background-admission.ts`, `commands/crew/tick-retire.ts`, `commands/crew/tick.ts`, `commands/crew/launch-session.ts`

## Implementation guidance

Start with the replay: a real child inside `trees prune --auto --wait --spec` stopped with SIGTERM, then a close-out on the same spec. It fails today with "close-out changed".

Second, find out what can be proven about a lock with no owner file. They store a PID and a nonce. Children of a stopped process lose their parent link but usually keep its group. Test with real processes and write the result in the ledger before relying on it. Until it is proven, those locks hold with a clear reason.

Clear a lock at the point where it would refuse a write, in `admit`. Do not add a sweeper. Commands without a scope conflict with every lock today, so one dead lock can refuse writes across the repository.

Read `workspaces/pass-writer.ts` first. It already does this for crew passes. `tests/crew-pass-writer.test.ts:28` expects another run to stay blocked by a dead pass. That expectation reverses here.

`workspaces/coordination.ts` is at the size guidance already, and `withLease` is 71 lines. New logic goes in the new file.

Carry the reason from the lease up to the printed line. The functions between return booleans, and a failed `Result` is truthy, so change callers together.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- A signal handler does not fix the hang. Git runs synchronously and no handler runs while it waits.
- Do not name the owner file `workspace.legacy-*`. Older versions refuse unknown names with that prefix.
- Lock removal steps differ on purpose. Share the proof of death, not the removal.
