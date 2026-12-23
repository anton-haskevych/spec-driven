---
kind: gotcha
applies-to: [phase 5+, load-bearing]
created: 2026-12-23T01:44:08-08:00
---

# A command that slept after its push is as dangerous as a late round

The lease guards rounds only. `pushClaim`, `deleteClaim` and `writeRecord` tell the hub without one, and a laptop can sleep between the push and that. So they note the newest event before the push and leave the hub alone when a newer *claim* event exists, and the record only walks forward from the stored tip. A release always writes its event, even when the hub never had the claim: it keeps a late round from adding it.

The simulator (`tests/simulator/sync.test.ts`) heals after every quiet round, so it misses some of these. `sync-round.test.ts` has them by name.
