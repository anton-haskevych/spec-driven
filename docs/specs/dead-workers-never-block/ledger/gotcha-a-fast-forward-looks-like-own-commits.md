---
kind: gotcha
applies-to: [phase 5+]
created: 2026-12-22T01:57:24-08:00
---

# A fast-forward makes other lanes' commits look like the worker's own

`ownCommits` in a release fact counts first-parent commits that are not merges. A startup `merge-back` that fast-forwards puts the commits of other lanes on the first parent, so a worker that did nothing looks like it made progress and its phase is retried for as long as other lanes land. `mergeIn` in `publish/merge-back.ts` therefore always makes a merge commit (`--no-ff`).

A launch whose checkout was not captured has no `ownCommits`. It neither counts as a try nor resets the count.
