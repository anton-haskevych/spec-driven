---
kind: decision
applies-to: [phase 1+, load-bearing]
created: 2026-12-30T02:37:57-08:00
---

# Places of setup and check phases are a field of the layout

`specLayout` keeps the one answer to "which branch, which base" (`oversee-one-spec/ledger/principle-one-spec-layout.md`). Setup and check phases get a field beside `groups`, and `placeOf` reads it. Never put them in `groups` or `edges.pr`: most readers of those decide what ships, and the probes failed there.

Rejected: a second lookup beside the layout. A reader that forgets it falls back to `default`, which is `feat/<spec>`, the very mistake this spec removes.
