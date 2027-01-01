---
work: code
code: true
---

# Phase 3 — New work after a merge gets its own PR

**Goal:** Work finished after its group's PR merged counts as new work, and the next PR opens for it.

**Outcome:** Finished work no longer shows as merged before it is, and its PR opens without a question. No cost. Small risk: about 20 old phases in one project can change from merged to built, because their work came after the merge.

**Files to touch** (under `skills/spec/tools/` unless the path says otherwise):
- `plan/delivery-history.ts`, `pr/actions/{next-pr,open}.ts`
- `crew/read-landed-work.ts`, `close/gather.ts`
- `skills/spec/handoff.md`, `skills/spec/references/crew/pr-moment.md`
- `tests/plan-phase-stage.test.ts`, `tests/release-credit.test.ts`, `tests/pr-merge.git.test.ts`, the fast tests of landed work and close

## Implementation guidance

Three of four merged PRs on a real board have no note of what they carried. In such a group every finished phase reads as shipped, so new work shows as merged and `pr open` answers that PR #1 carried everything. Put the distinction into `shipment`, where all readers get it. [Technical §4](../technical.md#4-new-work-in-a-merged-group) has both rules.

Don't ask Git for the board. It took 36 seconds for 400 questions and would call at least 48 phases unmerged that shipped long ago. A tick that came late for work the PR did carry must stay shipped wherever evidence is passed (`release-credit.test.ts`, "a legacy merge carries a commit even when the worker ticks it late").

`pr-merge.git.test.ts:209` already opens a second PR from a merged branch. Do it once more for a named group whose first PR has no delivery. That is the case that fails today.

`handoff.md` and `pr-moment.md` say never to open a second PR. What they mean is a second one for the same work. Say that, and that new work on a restarted branch gets the next PR. `next-pr.ts` advises merging main into the branch, which can clash with the squash. Name placing the phase again instead. `pr-merge.git.test.ts:240` pins that line.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- This phase needs nothing from phases 1 and 2. If it ships first, its advice to place again only helps once they are out, so let PR A go first when both are ready.
- `plan-phase-stage.test.ts:18` stays as it is: its task has no day.
- Real Git test of this phase: `pr-merge.git.test.ts`.
