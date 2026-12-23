---
kind: gotcha
applies-to: [phase 4+]
created: 2026-12-22T20:58:59-08:00
---

# A queued change that waits for the release must not stop what ends the release

`crew continue` refuses while a change of the spec is queued, and it alone ends the hold. A tick waiting for the hold would keep it up forever. So it is stored as refused plus `waits` (`record/outbox.ts`), and `unpublishedPlan` passes over it. `close-check` still names it.

- Refused, because versions before this one leave refused entries alone. A field of its own would have let them push it.
- The queue refuses fields it doesn't know: a new one goes into `ENVELOPE` (`record/intent-actor.ts`), or this version blocks its own entry.
- After the hold the old branch may be gone. The tick asks where its commit is before it pushes, or it brings the branch back.
