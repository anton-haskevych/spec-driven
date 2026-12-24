# Phase 2: persona council on the plan (2026-12-23)

Scope: a pure rule over Git commit notes, its Git reader, and which commit may close a task on the shared board. The risk is in replay,
moved branches and older versions. Council: Junio Hamano (what trailers, first-parent and pushes guarantee; code smells, layers), a SpaceX
flight-software engineer (lost, repeated and early notes, older readers; maintainability), Kent Beck (whole use case, tests, names; clean
architecture, clean code).
Inputs: the recon and preflight notes beside this file. Opinions only.

## Verdicts

| Question | Hamano | SpaceX | Beck |
|---|---|---|---|
| `readReport` pure, thin reader, all phases as input | keep | keep | keep |
| `TickIntent.named` and the exception in `push-commit.ts` | drop | drop | drop |
| Who brings the commit to the phase branch | the folder moves first | the caller pushes the tip first | the tick pushes the tip |
| Parked ends at any higher ack | done must win over it | wrong: an early ack hides the question | wrong: an ack for "merge" reads as the answer |

## Adopted

| What changes in the plan and where | Why (reviewer and evidence) |
|---|---|
| Items 4 and 5: no new field on the saved tick, no change to `publish/push-commit.ts`. A named commit must be on the phase branch already, in this folder or on origin. The caller lands the tip first (phase 4a) | All three. After the phase branch moved and the worker merged, the commit that names the task can never be pushed there by itself, only the merge can (tried by two with the real `pushCommit`). Once the tip is there, today's sender accepts the commit. Older versions read the tick |
| Item 3: only `--commit <sha>`. The branch is the one checked out, through `branchToPush` | Beck: `--branch` reads as where the commit lives. The guard for the default branch then comes with it (SpaceX 3) |
| Item 4: "the same commit again" is decided in `recordTick`, only when a commit was named | Hamano, SpaceX: `closedBySameSession` is pinned by `plan-ops-tick.test.ts` and serves ordinary ticks |
| Item 1: parked ends when the caller's answer number is confirmed. `readReport` takes `answered: { sha, number }` from the worker's row. Without it a park stays | SpaceX, Beck. Kept in the rule, not moved to 4a, because task 2.2 asks for it here |
| Item 1: a checked done also ends a park | Hamano: `technical.md` counts a checked done as a confirmation |
| Item 1: a branch that doesn't begin with `Spec-Session` is a problem | Hamano: merging one's own branch into the phase branch hides all commits from `--first-parent` without a word |
| Item 1: any task that is in this phase now counts, whatever its id. `<this phase>.<n>` is followed elsewhere | SpaceX 4 |
| Item 2: `unfold`, names in any case | Hamano, tried |
| Tests: parked, then an ack for another message. Real Git goes on after the move: merge, read again, closed, read by another session, nothing changes | SpaceX, Beck: the blocker survived the first proposal |

## Not adopted, and why

- **The tick itself pushes the tip** (Beck). A tick would wait on the network and move work it doesn't name. Landing belongs to the action
  that carries (`carry-cloud.ts`), which has the lease, the gate and the overseer to tell.
- **The folder must move before the tick** (Hamano). Edits in the folder would hold work that is safe to publish. The tick accepts both.
  His finding stands and goes to phase 4a: a folder with commits of its own must not be passed on origin.
