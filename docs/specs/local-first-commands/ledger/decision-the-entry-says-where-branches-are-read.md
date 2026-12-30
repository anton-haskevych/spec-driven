---
kind: decision
applies-to: [phase 7+]
created: 2026-12-29T23:50:52-08:00
---

# The entry says where origin's branches are read

`sharedLaneProblem` and `unlandedWork` serve starts and previews. Each preview ran `ls-remote` and `fetch` when finished work waited for
the shared branch. Now the world they get can carry `origin` (`OriginTips`): a preview puts `listedTips` there. Without it origin is asked.

- `tips(refs)` has three answers. A ref that is missing from the list is not on origin. Only a refusal means that nobody knows. An unpublished lane may start, and a deleted one has nothing to tell.
- The council wanted `shared-lane` on the hub for starts too. The hub's claims are 15 s old and its branches 60 s, so a lane that somebody took, fixed and gave back in between would look free at its old commit. A start keeps its one question.
- `hubPlans` reads the board in the hub whatever the folder's settings say. `readPlansAt` obeys them, and a folder that was cut before the board was turned on would get an old copy.
- `join` answers from here only when the plan is on the board and its banner on main. Otherwise a banner that failed would never land.
- `join --tidy` and `record export --unjoin` need `fresh`. Tests that call them directly need `roundFor` first.
