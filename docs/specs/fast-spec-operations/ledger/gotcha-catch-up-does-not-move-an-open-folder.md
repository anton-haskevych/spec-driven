---
kind: gotcha
applies-to: [phase 2a, 6]
created: 2026-12-22T16:24:35-08:00
---

# `catchUp` can't move a branch that is open in a folder

`trees/acquire.ts:69` runs `git branch -f` and ignores the result. Git refuses that for a branch checked out in any folder, and the function still says `current`. Move an open folder with `merge --ff-only --no-autostash` and check the result, as `publish/sync-main.ts:45` does.
