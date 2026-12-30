---
kind: gotcha
applies-to: [phase 6, 7]
created: 2026-12-30T04:25:09-08:00
---

# Evidence that begins with 7 hex characters is read as a commit

`taskCommit` (`plan/docs/task-evidence.ts`) takes 7 to 40 characters from `0-9a-f` at the start, so "1240000 rows imported" is a commit to it. A whole id followed by "on origin/" is even refused for work without code (`plan/ops/tick.ts`), and the crew would try that tick for ever. `evidenceLine` puts `Seen: ` in front. Evidence that a local worker types isn't protected.
