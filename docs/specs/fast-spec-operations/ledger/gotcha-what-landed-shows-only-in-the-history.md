---
kind: gotcha
applies-to: [phase 10, 11]
created: 2026-12-23T16:28:50-08:00
---

# Whether a change landed shows in the board's commits, not in its documents

When the answer to a push gets lost, the board as it is now can't tell for most commands: a task may be reworded since, a question answered, a title overwritten. The commit can. Planned on the board before it, the change gives exactly the documents of that commit. `old-files/landed.ts` does this for changes of older versions, and all 13 kinds were recognized on commits that 2.101.0 made. Changes of this version carry a marker and don't need it.

- Leave out what every writer adds (`sessions/…`, `meta.json`), and never count a plan that changes nothing.
- Plan as the sender does (`sendPlanning`). `changePlanners` keeps `unpushed` on a tick.
- A commit has whole seconds. Don't filter with `git log --since`: it stops at the first older date, and another computer's clock can be behind.
- Read the remote only after nobody can write any more, or a push that is under way is missed.
- For a minute after a failed round `refresh` answers without asking again, so "didn't answer" can be a minute old.
