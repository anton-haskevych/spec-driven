---
kind: gotcha
applies-to: [phase 5, 6, load-bearing]
created: 2026-12-29T20:00:43-08:00
---

# One start asked four times whether a change is unsent, and only the first look may

`unpublishedPlan` ran when a crew picks, in the second look, when the lane is published and when the worker's branch is cut. Local claims asked through `verifyStart`. Sending once at the beginning is not enough: a tick saved in between refused the start after its claim and branches are on origin.

Since phase 5 `sendBeforeStart` sends what there is, and the first look judges what stayed. After that nothing older can be left, so no later step asks. Don't add the question again further down. Completion and release use the same function and stay strict.

A row that no planner can read counts as stuck, not as sendable. Phase 6 needs its kind registered before it saves one, or it holds every start of its spec.

See the [review](../reviews/2026-12-29-saved-changes-and-starts.md).
