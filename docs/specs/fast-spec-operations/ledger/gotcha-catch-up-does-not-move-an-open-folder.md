---
kind: gotcha
applies-to: [phase 6, 10]
created: 2026-12-22T16:24:35-08:00
---

# Move an open folder only through `core/fast-forward.ts`

`git branch -f` refuses a branch that is open in any folder. `merge --ff-only` can exit 0 without moving (`mergeOptions=--squash`), leave conflict markers (autostash) and silently overwrite ignored files. `fastForward(git, target)` switches all of that off and compares HEAD afterwards. `syncMain`, `publish/save.ts`, `plan/revision/publication.ts` and `trees/freshness.ts` use it. Since phase 2a no other code runs `merge --ff-only`.

Fetch with `pinBranch`/`pinDefault`: they say `absent` for a branch that is gone, and a plain `git fetch origin <branch>` leaves no tracking ref in a narrow clone.

A fetch takes seconds. Read sessions, claims, reservations and edits again after it, right before the move (`trees/place.ts`).
