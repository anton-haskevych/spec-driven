---
---

# Phase 3a · Continue on the next branch after a merge

**Goal:** Restore the crew's working destination after each merge, whatever was left out of the release.

**Outcome:** the same crew carries on after a merge, also when a half-built phase was left out of the release. Higher effort. A refusal here would leave a spec stuck once phase 4 exists.

**Start with [contract 3](../technical.md),** *Identity and transitions*, from “Reuse `crew continue`” on.

**Files to touch** (relative to `skills/spec/tools/` unless otherwise specified)

- `commands/crew/continue.ts`, `plan/ops/{spec-branch,continue-branch}.ts`, `crew/branch-history.ts`
- `crew/{join-release,kept-work,read-release-contents}.ts`, `commands/merge-back.ts`, `commands/crew/delivery.ts`, `pr/actions/open.ts`

## Implementation guidance

Extend the existing transaction in `crew continue`. `continueOwned` is over 70 lines, so split it first. The lane checks became a report (`crew/kept-work.ts`), because continuing touches no lane.

Verify the merge on the default branch and use exact merged-head evidence for a squash. After one, the new branch starts at a join commit ([why](../ledger/decision-the-next-branch-knows-what-shipped.md)), so no lane is moved: every lane is kept as it is, the ones with work of their own are named, and the next worker brings the new branch in. Protect outstanding changes and claims. Exercise lost replies at each publication boundary and recover the same branch on retry. Respect an intentional pause and skip an empty continuation.

## Deliverables

The tasks are on the board: `phase tick ship-completed-phases 3a <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Proof and handoff

**The case most likely to be missed:** phase 3 has commits only in its own lane and no claim. Phases 1 and 2 merge. The continuation goes through, and a worker then finishes phase 3 and merges it back. Run it after a merge commit and after a squash.

Test the deleted, retained, missing-tree and diverged cases through `tests/continue-branch.test.ts` and the ordinary Git fixture. Also continue while an independent group has a babysitter. Compare the second PR's contents and review sections. An unchanged earlier delivery cannot finish the current run.

Extend the collision case with live lane `pr23` and integration PR #23. Keep stale-plan refusal, preserve the lane and archive once on a fresh retry. Include an external rebase under a squash default and an unknown method with an extra unreviewed lane commit. Distinguish work added after merge from a deployed phase with a contradictory open task.

Hand phase 4 a working path from an observed merge to the next branch, with early opening still disabled.
