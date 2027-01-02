---
kind: gotcha
applies-to: [load-bearing]
created: 2027-01-01T21:20:42-08:00
---

# A kept "yes" doesn't mean that this clone has the commit

Three commands asked `inHead(head, { head })` only to bring a PR's commits here. Since commands share the hub's answers, another clone can have said "yes", and nothing is fetched. They use `hasShipped` (`plan/merge-evidence.ts`) now, which looks in this clone.

Answers belong to one tip of main. After a fetch of main `gitMergeEvidence` starts a new book, or a "no" about the old tip would stay. And only an answer about the hub's own main is saved, because a clone that is behind would overwrite it.
