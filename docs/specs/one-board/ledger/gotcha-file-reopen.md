---
kind: gotcha
applies-to: [phase 1, 2, 3]
created: 2026-12-26T13:11:05+00:00
---

# Recheck file status across the record push

Main can reopen a spec while a close is on its way. The reopen still sees the old card.
The close still sees the finished spec. Both pushes can succeed. Check file specs judged
terminal again after delivery. Upkeep should also check already-joined and unchanged
plans so an interruption between refs can recover.
