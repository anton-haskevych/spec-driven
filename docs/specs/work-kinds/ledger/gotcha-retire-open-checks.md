---
kind: gotcha
applies-to: [phase 6, phase 7]
created: 2026-12-26T14:29:00+00:00
---

# Retirement accounts for the work open before the revision

A revision that drops a waiting task and retires its phase together fails disposition.
Keep real work intact with its successor. For obsolete waiting alone, correct consumers
and drop only the reviewed ordinary tasks, then reread before retiring the empty phase.
Preserve approvals, evidence and questions throughout. See `plan/revision/transfer.ts`, checkDisposition.
