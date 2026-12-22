---
kind: gotcha
applies-to: [phase 4, 5, load-bearing]
created: 2026-12-21T20:12:49-08:00
---

# A commit can still refuse after the last check

`reservations.json` has its own lock file, and the next document is checked while saving. Both can refuse after every control and claim check has passed. Anything permanent that goes with a removal is written inside `commit` in `crew/reservation-transaction.ts`, under that lock.

Strict Git stubs throw on an unknown command, and `transaction` turns a throw into "unverified worker reservations". A close that fails with that reason in a fast test usually misses a stub answer for `rev-parse` or `rev-list`.
