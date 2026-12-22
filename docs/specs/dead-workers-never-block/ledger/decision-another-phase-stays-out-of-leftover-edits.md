---
kind: decision
applies-to: [phase 5+]
created: 2026-12-22T01:57:24-08:00
---

# Another phase stays out of the edits an ended worker left

The last closed launch in a folder says whose edits they are (`foreignEdits` in `crew/left-work.ts`). While its phase is unfinished, any leftover keeps another phase of the lane out. Once it landed, only edits of tracked files do: `merge-back` lets untracked files through, so a healthy handoff can leave a stray one, and holding for that would stop good lanes. A targeted launch with a note always goes ahead.

The stop after two tries and this check sit in the picker, so they also run again after placement. A stopped phase keeps its edits safe but holds its lane, and the `held` line names the way on.
