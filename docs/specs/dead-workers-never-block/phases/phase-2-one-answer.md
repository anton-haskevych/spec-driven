# Phase 2 — One answer to "still running?"

**Goal:** launches, picks, slots and status use one answer, and old launch rows stop blocking anyone.

**Outcome:** crews are no longer blocked by workers that finished or died long ago, and a refused launch names what is in the way · replaces several separate checks with one · medium risk, it decides when work may start.

**Files to touch:**
- `skills/spec/tools/core/pid-file.ts`, `sessions/proc-starts.ts`, `runtime/claude/job-inventory.ts`
- `skills/spec/tools/runtime/liveness.ts`, `crew/gather-liveness.ts`, `crew/holds.ts` (new)
- `skills/spec/tools/crew/launch-receipt.ts`, `crew/launch-recovery.ts`
- `skills/spec/tools/runtime/crew-host.ts`, `runtime/codex/worker-status.ts`, `runtime/codex/worker-capacity.ts`
- the phase 2 readers in technical.md → *Readers to move*

## Implementation guidance

Build from the inside out: probe, pure decision, gatherer, then readers one at a time. Delete each reader's old check in the commit that moves it. Leaving one behind adds a fourth answer.

Before any reader changes, split the list in `commands/crew/targeted-launch.ts`. It marks work busy and also makes dependents wait for merge-back (`crew/pick.ts:81-91`). Dependents keep today's list in this phase, so lane order does not change.

The 40-row fixture is the acceptance test: 4 hold and 36 do not. Which of the 36 landed is phase 4's question. In the real case the launch check accepts `send-a-sold-gift-card` phase 1 with a coordination note, and the shared-file warning about the other spec still appears.

A damaged job folder or session file must make only its own worker unknown. If it cannot be tied to a worker, `listsComplete` is false and Claude rows without a reservation hold with the file named.

A freed target can be launched again while its old row is still in the same run file. See *Rows in a run's own file* in technical.md and test it through `launchCrewSession`, up to the saved receipt.

A refusal returns a reason from `launchCheck` in every branch. `target not eligible` must not be printed alone.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- Rows stay in the files. They only stop holding. Phase 4 clears them.
- The prototype that filtered by the job list alone is unsafe for Codex. Do not copy it.
- A blocked worker with a confirmed dead process now counts as ended. `crew-capacity-restart.test.ts:37` changes for that reason only.
