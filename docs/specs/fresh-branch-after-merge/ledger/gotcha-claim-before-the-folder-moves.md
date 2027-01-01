---
kind: gotcha
applies-to: [phase 2]
created: 2026-12-31T20:05:15-08:00
---

# A line that changes a folder has to say "claim first"

The first claim of a crew's worker compares HEAD with the commit of its launch and refuses with "the prepared checkout changed" (`checkoutProblem`, `crew/required-code.ts`). So a placement line that asks for a merge or a commit says to claim the phase before that. Otherwise a worker that follows the line word for word can never claim.
