---
kind: gotcha
applies-to: [phase 8, 9, 11]
created: 2026-12-23T13:42:10-08:00
---

# A person's session that closed still has its place until somebody looks

Nothing writes the end of a session that is only closed. Its row in `workers` stays `started`, and `releaseEndedClaims` leaves claims alone whose session has a place. A crew's tick looks after every worker first, so it never shows there. Whoever else wants to release or judge claims calls `lookAfterPeople` (`crew/settle-ended.ts`) before.

A claim also waits for its session's unsent changes (`madeBy` in `plan/send-first.ts`), for ended sessions too.
