---
kind: decision
applies-to: [phase 1, 2, 3]
created: 2026-12-22T18:03:48-08:00
---

# A proven merge is stored on the producer phase

`pr open` keeps the submitted phase and task membership on the PR document. Once the merge is verified, the PR number, head, merge commit and covered task IDs go on the producer phase as a list. A restart of spec-branch mode replaces the default PR document (`plan/ops/spec-branch.ts:32-52`), so proof kept only there would disappear.

An older plugin can record the merge first. `board/pr-sync.ts` then sees no change, so a merged PR without proof must be tried again while an open phase waits for it. A missing PR head in the local clone means unknown, never "not merged".

The proof is its own record write after the PR sync, planned from the PR document at the tip (`plan/merge-proof.ts`). It doesn't matter who recorded the merge or with which version. Only foreground board reads write it. A background pass reports it through `owedMerges`, which marks the run pending so the overseer's tick writes it. A foreground read that proves a merge is taken again, so the consumer can start in the same tick.

A PR document with an empty `delivery` means nothing was finished when it was submitted. It is not a missing membership, so commits are never used to rebuild it. Running `pr open` again on the open PR refreshes it.
