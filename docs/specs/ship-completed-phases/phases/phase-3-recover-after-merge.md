---
---

# Phase 3 · Remember each release and recover the next branch

**Goal:** Keep phase attribution correct and restore the original crew’s working destination after each merge.

**Outcome:** The same crew can continue after a merge and tell which release shipped each phase. Higher effort. Misattribution could hide work or repeat a release.

**Start with the [second release failure](../research/2026-12-20-wave-3-wait-and-resume.md).** Use the candidate from phase 2. A PR made from the new branch must survive numbered reconciliation, closure and a later release. Follow [contract 3](../technical.md).

**Files to touch** (relative to `skills/spec/tools/` unless otherwise specified)

- `plan/docs/pr-doc.ts`, `plan/{delivery-history,pr-sync,phase-stage}.ts`, `plan/ops/{spec-branch,continue-branch}.ts`
- `board/{pr-sync,joined-activity,card-rows,flight-pr,attention}.ts`, `pr/resolve.ts`, `commands/pr/status.ts`, `pr/actions/{hold,merge}.ts`
- `commands/crew/continue.ts`, `crew/{branch-history,completion}.ts`, `trees/{place,acquire,prune-rules}.ts` and `close/gather.ts`

## Implementation guidance

Follow [the hub decision](../ledger/decision-fit-the-hub.md). Keep reading a PR from GitHub in one function that takes a spec and returns what it saw. Phase 4's wait calls it, and later the sync can.

Bind actual membership when a candidate is submitted. Resolve by repository, number, base, branch and head. Support both initial and continued branch names. Require fresh lookup for ambiguity. Protect historical PRs from stale sightings and another PR that happens to point at the same commit.

Project delivery by phase and covered tasks. Keep the old phase credited while its lane is reused. Avoid marking untouched work merged. Handle old records lacking the new fields and preserve unrelated data through read, replacement and archive. Cover the online board writer as well as direct commands. An older version is refused by the spec's layout.

Extend the existing continuation transaction. Verify a merge on the default branch, use exact merged-head evidence for a squash, preserve the old checkout when necessary, and protect outstanding changes and claims. Exercise lost replies at each publication boundary. Recover the same branch on retry. Respect an intentional pause and skip empty continuation.

## Deliverables

The tasks are on the board: `phase tick ship-completed-phases 3 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Proof and handoff

Replay phases in lanes A, B, A, C, A across three releases. Assert the original phase retains its first PR throughout, and compare actual second PR contents and review sections. Test the deleted, retained, missing-tree and diverged cases through `tests/continue-branch.test.ts`, `plan-pr-sync.test.ts`, `pr-merge.git.test.ts` and the ordinary Git fixture. Confirm an unchanged earlier delivery cannot finish the current run.

Extend the existing collision case with live lane `pr23` and integration PR #23. Keep stale-plan refusal, preserve the lane and archive once on a fresh retry. Include an external rebase under a squash default and an unknown method with an extra unreviewed lane commit. Distinguish work added after merge from a deployed phase with a contradictory open task. Preserve both the old evidence and the outstanding work.

Hand phase 4 a working observation-to-continuation path with the new opening action still disabled.
