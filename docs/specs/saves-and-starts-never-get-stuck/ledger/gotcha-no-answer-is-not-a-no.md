---
kind: gotcha
applies-to: [phase 2, 5]
created: 2026-12-30T03:04:08-08:00
---

# A push without an answer can still arrive, and a hook's no is final

Three cases look alike when origin is read after a push:

- **No answer, origin unchanged:** unknown. `sync/send-claims.ts` takes a no for "nothing is on its way" and drops its two-minute wait (`canStillArrive`). A late push then brings back a claim that was given back.
- **A hook or a rule said no, and main moved meanwhile:** still a no. Hooks run up to ten minutes, so main often moves. Taken for a lost race, the failing hook runs five times and its reason is lost.
- **Our commit with somebody's on top:** arrived. Compare by ancestry, not by equality.
