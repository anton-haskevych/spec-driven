---
kind: gotcha
applies-to: [phase 2, 4, 5]
created: 2026-12-22T16:24:35-08:00
---

# A worker that ended can run again

A message or `claude --bg --resume` starts an ended worker again, and a person can resume one by hand. If its slot, target and folder were given away, two workers share a folder and the database sees one. Take all three again first, and refuse when one is taken. See `dead-workers-never-block/ledger/gotcha-ended-is-not-yet-reusable.md`.
