---
kind: gotcha
applies-to: [phase 4, 7, load-bearing]
created: 2027-01-01T21:01:24-08:00
---

# When to look again has to come from every merge, never from `why`

`why` is the first reason a settle met. "awaiting manual release" can stand in front of a release that runs, and then the pause would be a day. So `observeReleases` (`sync/release-observe.ts`) says when to come back, over the same merges it picks its questions from, and the earliest time wins. Two lists for that would differ, and a merge that only the second one has would be due for ever.

Whoever adds a way to leave something open has to give it its own `again`. Nothing else starts a settle on a quiet board for a day.

Two causes that nobody saw while a repeat hid them: a fetch that failed looked like a commit that is missing, and a "no" from a cut clone looked like any other "no".

A test that waits with `while (await at.round())` hangs for good when the rule under test is broken. Use `untilStill` and `untilDue`, which have a limit.
