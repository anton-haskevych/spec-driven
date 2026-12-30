---
kind: principle
paths: [skills/spec/tools/record/change-kinds.ts, skills/spec/tools/plan/plan-intents.ts, skills/spec/tools/plan/revision/saved-revision.ts]
created: 2026-12-30T00:43:05-08:00
seen-in: [spec-knowledge-preservation]
---

# A saved change that says more is a new kind

When a waiting board change needs another field, give it a kind of its own in `CHANGE_KINDS` with `goesFirst` and `keptWhenDropped`, as `addPlaced` and `taskCovered` do. An older version on the same computer leaves a kind it doesn't know waiting, together with everything saved after it for that spec.

A new field on an old kind is different: saved arguments are read strictly, so the older version takes the change out of the queue as unreadable. `needsWriter` avoids that by stopping every older session on the computer, in all projects.
