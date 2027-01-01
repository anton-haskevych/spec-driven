---
work: code
code: true
---

# Phase 3 — New work after a merge gets its own PR

**Goal:** Work finished after its group's PR merged counts as new work, and the next PR opens for it.

**Outcome:** Finished work no longer shows as merged before it is, and its PR opens without a question. No cost. Small risk: a few old phases in one project can change from merged to built, because their work came after the merge.

**Files to touch** (under `skills/spec/tools/` unless the path says otherwise):
- `plan/{delivery-history,phase-stage}.ts` and the callers that [technical §4](../technical.md#4-new-work-in-a-merged-group) lists, `pr/actions/{next-pr,open}.ts`
- `crew/read-landed-work.ts`, `close/{gather,origin-seen}.ts`
- `skills/spec/handoff.md`, `skills/spec/references/crew/pr-moment.md`
- `tests/plan-phase-stage.test.ts`, `tests/release-credit.test.ts`, `tests/pr-merge.git.test.ts`, `tests/close-gather.test.ts`, a new fast test for `phaseCommits` (only `landed-work.git.test.ts` reaches it today)

## Implementation guidance

Three of four merged PRs on a real board have no note of what they carried. In such a group every finished phase reads as shipped, so new work shows as merged and `pr open` answers that PR #1 carried everything. Put the distinction into `shipment`, where all readers get it. [Technical §4](../technical.md#4-new-work-in-a-merged-group) has the rule.

Start with the proof: `mergeProofs` credits a commit in the PR's head however late it was ticked. Then the readers need only the end of the PR and never ask Git. Asking Git for every finished phase would call at least 48 phases unmerged that shipped long ago. The strict answer with evidence stays as it is, or `crew continue` would leave finished work behind that never reached the shared PR. Pin that in `release-credit.test.ts`: ticked in time, commit not in the head, "owed" with evidence and merged on the board.

`pr-merge.git.test.ts:209` already opens a second PR from a merged branch. Do it once more for a named group whose first PR has no delivery. That is the case that fails today. Tick the new phase on the day of the merge, and look at the title and body of the PR too. Put a phase beside it that PR #1 carried and that was ticked late: it stays merged after PR #2 opened, and #2 doesn't claim it.

`handoff.md` and `pr-moment.md` say never to open a second PR. What they mean is a second one for the same work. Say that, and that new work on a restarted branch gets the next PR. `next-pr.ts` advises merging main into the branch, which can clash with the squash. Name placing the phase again instead. `pr-merge.git.test.ts:240` pins that line.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- Closing asks phase 1's question whether the branch has the merge, and the advice to place again would be the old loop without phase 2. All three ship in one PR.
- `next-pr.ts:30` asks whether HEAD has the merge with a copy of its own. Use the same question as phase 1.
- `close-gather.test.ts` also covers a phase without code on a group that shipped (no question) and where closing says the new work is: on its branch, not on main.
- `plan-phase-stage.test.ts:18` stays as it is: its task has no day.
- Real Git test of this phase: `pr-merge.git.test.ts`.
