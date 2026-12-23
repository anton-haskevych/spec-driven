---
kind: decision
applies-to: [phase 1, 2, 3]
created: 2026-12-22T18:03:48-08:00
---

# A proven merge is stored on the producer phase

`pr open` keeps the submitted phase and task membership on the PR document. Once the merge is verified, the PR number, head, merge commit and covered task IDs go on the producer phase as a list. A restart of spec-branch mode replaces the default PR document (`plan/ops/spec-branch.ts:32-52`), so proof kept only there would disappear.

An older plugin can record the merge first. `board/pr-sync.ts` then sees no change, so a merged PR without proof must be tried again while an open phase waits for it. A missing PR head in the local clone means unknown, never "not merged".
