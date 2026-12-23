---
kind: gotcha
applies-to: [general]
created: 2026-12-22T23:05:44-08:00
---

# The import table's exceptions must match exactly, so fixing one means deleting its line

`tests/runtime-boundaries.test.ts` lists by name what breaks the table today: three rules files (`IMPURE_RULES`) and eight imports (`HOST_OR_ENTRY_IMPORTS`). The test fails on a new violation and also when a listed one is gone. Phase 2 makes `claims/rules.ts` pure and takes it out. `verify` runs this test only when it was edited, so a phase that touches imports runs it by name.
