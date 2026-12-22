---
kind: gotcha
applies-to: [phase 3+]
created: 2026-12-21T19:22:45-08:00
---

# workspace.lock is one name for many locks

Every exclusive and crew lock uses this file name, so a name says nothing about its owner. Its token starts with a random id, the nonce, that only one process ever uses. The owner record is named after that nonce and written before the lock (`lock-owner-<nonce>.json`). A nested crew lock reuses the outer nonce, so one record covers both.

Never remove `workspace.lock` by name. Remove it with the exact token you judged, under its guard.
