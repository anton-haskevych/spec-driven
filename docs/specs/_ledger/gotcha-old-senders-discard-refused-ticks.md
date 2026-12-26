---
kind: gotcha
paths: [skills/spec/tools/record/next-group.ts, skills/spec/tools/sync/send.ts, skills/spec/tools/record/layout.ts]
created: 2026-12-26T12:56:00+00:00
seen-in: [work-kinds]
---

# Protect the sender before changing what an offline tick can prove

At 93c3d22c an unsupported per-spec layout stops a stale write. A readable tick
then gets an ordinary refusal in nextGroup. settle keeps only recovery rows
and notes, so giveUp deletes that tick's original evidence on the sending
computer. A new command name helps only with newly saved changes. Exercise
the old sender with its own hub before relying on recovery during rollout.
