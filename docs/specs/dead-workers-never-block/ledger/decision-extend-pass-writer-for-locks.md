---
kind: decision
applies-to: [phase 3]
created: 2026-12-21T19:22:45-08:00
---

# Lock records extend pass-writer.ts

`workspaces/pass-writer.ts` already saves who made a crew pass's lock and clears it after a crash. Widen it to every lock and remove the old file. Rejected: a second owner file beside it, which gives two cleaners.

Locks from older versions have no record and hold, unless task 3.2 proves a rule.
