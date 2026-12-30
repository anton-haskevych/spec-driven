---
kind: gotcha
applies-to: [phase 5, 6, load-bearing]
created: 2026-12-29T20:00:43-08:00
---

# One start asks four times whether a change is unsent

`unpublishedPlan` runs when a crew picks, in the second look, when the lane is published and when the worker's branch is cut. Local claims ask through `verifyStart`. Sending once at the beginning is not enough: a tick saved in between refuses the start after its claim and branches are on origin.

Decide once what the start depends on, and ask later only about that. Completion and release use the same function and stay strict.

See the [review](../reviews/2026-12-29-saved-changes-and-starts.md).
