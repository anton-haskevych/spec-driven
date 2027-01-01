---
kind: decision
applies-to: [phase 1, 2]
created: 2026-12-31T19:33:03-08:00
---

# Ask about the commit that would be sent, never about a place

Whether a branch is still "merged" depends on a commit: does it contain the merge? The caller names it. For a push it is the commit to push, for a claim the folder's HEAD, for reading documents origin's tip.

The first plan asked origin's tip for cloud workers. A cloud start would then refuse the push that brings the restart to origin, on every try. `push` in `crew/land-cloud.ts` already has the commit.
