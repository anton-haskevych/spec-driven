# Phase 2 recon: from a cloud worker's commits to ticks

Paths under `skills/spec/tools/`. One wave of two explorers, plus own reading and a probe with real Git.

## The seam

1. New: `git log` on `<base>..<tip>` → `CloudCommit[]` (`crew/read-cloud-branch.ts`) → `readReport` (`crew/rules/cloud-report.ts`). No
   caller yet: phase 4a's `carry-cloud.ts` ticks what the report names.
2. `phase tick` → `commands/phase/tick.ts:7` → `plan/record-writer.ts:41` → `recordTick` (`plan/record-tick.ts:20`) → `tickCommit` (:51),
   which reads HEAD and the checked-out branch → saved in the hub → `sync/sender-ports.ts:73` `bringTicked` → `publish/push-commit.ts:10`.

**The phase file is wrong on one point.** It says the push step already accepts a commit that is on origin. It accepts one that is
on *that branch* of origin. For a commit on the cloud branch only, with the phase branch in this clone (always so: the phase has a folder),
`push-commit.ts:28` sees a local branch without the commit, asks origin, and answers `gone: … is no longer on feat/x`. The tick is given
back. Tried with real Git. That line protects a commit its session dropped (`record-tick-offline.git.test.ts`, "left the branch").

Other facts:
- The sender has no guard for code on the default branch. Only `branchToPush` does, and only for HEAD (`publish/push.ts:101`).
- A saved tick must read back equal (`plan/intents.ts:23`). A field an older sender doesn't know makes it drop the tick, with news to the
  session. The task stays open: no wrong tick.
- `closedBySameSession` (`plan/ops/tick.ts:94`): the same session gets "already done". Another session gets a refusal, also for the same commit.
- Git reads notes also in upper or lower case, and gives an empty `Spec-Session:` back. Several `key=` in one `%(trailers:…)` work, in order.
- `Recommended: yes` right above the notes is a trailer to Git, so cutting the whole last paragraph would lose the recommended answer.

## Reuse

`core/bring-commit.ts` brings the tip. `core/gate.ts` `isGateItem` is pure. `plan/ops/tick.ts` `findTask` can't be loaded by a rule: its imports reach files
and Bun (`runtime-boundaries.test.ts:113`). `Task` and `PhaseDoc` can be imported as types. `codeOnDefaultBranch` takes a range.
`taskCommit` reads the commit of a done task. Release 5 (fast-spec-operations) changes `tickCommit`'s last lines, `push-commit.ts` line 6 and its
last line, and the `pushCommit` call in `sender-ports.ts`.

## Testing estimate

- First test: `tests/cloud-report.test.ts`, "tasks are named by the first commit that finishes them", a plain table with a small `commit()` builder.
  `bun test ./skills/spec/tools/tests/cloud-report.test.ts`. Fails today: the module is missing, then on the assertion with a stub.
- Real Git: a new `describe` in `tests/record-tick.git.test.ts` (no new allowlist entry, no higher cap, which release 5 also raises).
  A cloud branch with a merge of main, read and ticked in a clone that has the phase branch, twice, then a phase branch that moved.
- No file nears 250 lines.
