---
kind: decision
applies-to: [phase 1+]
created: 2026-12-24T12:40:14+00:00
---

# Triggers in the hub note every overseer, not our code

A row in `run_overseers` that is missing means a chat nobody reads, and with it what Anton said there. Older plugin versions keep writing `runs` and don't know the table. After two takeovers by them a repair at the next look would see only the last one. A trigger on `runs` fires for whoever writes, in the same change.

`run_overseers` stands before `runs` in `hub/schema.ts`, so after damage its rows are copied first and the trigger adds none twice. When you add a column that a new row needs, change the trigger under a new name: `CREATE TRIGGER IF NOT EXISTS` keeps the old one.
