# Phase 4 — Settle dead workers and ended claims

**Goal:** normal ticks and launches close or reopen the work of dead workers, one at a time, with no repair command.

**Outcome:** finished work closes even when its paperwork is incomplete, and ended claims can be taken over · one place clears records instead of several · highest risk phase, it removes holds, so proof comes first.

**Files to touch:**
- `skills/spec/tools/crew/settle-launch.ts`, `crew/landed-work.ts` (new)
- `skills/spec/tools/commands/crew/tick-retire.ts`, `commands/crew/tick.ts`, `crew/retirement.ts`, `crew/background-admission.ts`, `crew/claim-recovery.ts`
- `skills/spec/tools/crew/pick.ts`, `crew/lane-close-out.ts`, `crew/completion.ts`, `commands/crew/delivery.ts`
- `skills/spec/tools/claims/rules.ts`, `commands/claim.ts`, `claims/live.ts`
- the phase 4 readers in technical.md → *Readers to move*

## Implementation guidance

The old gates come with the new path. `releaseBackground` has its own test for "ended" and `canDispatch` refuses any leftover claim. The crashed job, the deleted job and the claim with no receipt must each go through the real closing path, not only through `livenessOf`.

The merge-back check comes first. `waitsOnOpenLane` is the only thing that stops a dependent phase from starting before the other lane's work is on the shared branch. Finishing a run and the PR moment have the same gap. Compute the fact with the board inputs and pass it to the picker as data. An earlier decision rejected a Git call inside the picker.

Then the order of writes in technical.md → *Settlement*. The table there is the test: one case per stop, checking the grant and `Continue phase` too. The case that matters most is a Codex worker whose reservation is gone and whose row remains.

`tick-retire.ts` closes healthy workers today. Replace its loop, do not add a second path beside it.

Settle each launch on its own. One failure adds one line and the tick continues.

`claims/rules.ts` returns unknown for every non-live claim under a Codex host. Pass the evidence in instead of reading the host inside the rule. Unknown still refuses a take-over. Only the text that suggests a command that will be refused changes.

A blocked babysitter follows the same rule. The Bun babysitter case is the replay.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- Keep the hold in `claim-command.git.test.ts:104`. Liveness is truly unknown there.
- Ended with landed work unknown frees the slot and folder. Dependents keep waiting.
- An absent claim alone does not prove a clean release.
