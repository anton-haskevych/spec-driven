---
kind: gotcha
applies-to: [phase 5, 8]
created: 2026-12-23T05:36:49-08:00
---

# Whoever checks a start again has to leave out that worker's own row

A start is checked twice: before it takes its place, and once its folder is there. By then its row says already what it
was sent for. The second look counted that row as "somebody was sent for this review", so every launch for requested
changes was called off, and only a test of the old launch, moved to the rows, showed it. Each new question to the rows
during a start gets the workers without this one (`commands/crew/second-look.ts`).
