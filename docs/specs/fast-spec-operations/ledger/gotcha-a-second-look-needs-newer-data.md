---
kind: gotcha
applies-to: [phase 7+, load-bearing]
created: 2026-12-23T06:24:44-08:00
---

# A look that confirms an earlier one needs data read after it

`secondLook` runs after a worker's folder was made, because someone may have parked or finished the phase meanwhile. Today it fetches. With the hub and a round every 15 s it would read the same rows as the first look and always agree. So it passes `after`, and "nobody could read the remote since" is a refusal.

`current()` (`sync/keep-current.ts`) never fails and says nothing: a round held by another session or a failed one looks like success. Ask the read times, or make it answer. Three council seats found one half of this each on December 23.

A test that plays a whole start needs a clock that moves on with every look. With one that stands still the second look is never newer, and nothing starts (`tests/crew-tick.git.test.ts`).
