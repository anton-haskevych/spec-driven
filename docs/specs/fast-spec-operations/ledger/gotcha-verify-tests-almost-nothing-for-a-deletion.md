---
kind: gotcha
applies-to: [general]
created: 2026-12-22T16:53:25-08:00
---

# `verify` tests almost nothing when a change only deletes files

`scripts/phase-tests.ts` runs edited unit tests, else the tests that import a changed file. A deleted file has no importers left, so a deletion runs only two smoke tests. It never runs `*.git.test.ts`. After a deletion run the unit tests that import an edited helper, by name. Don't run the edited real Git files: three of them took 9 minutes on December 22, and Anton stopped the rest. `bun check` and lint catch most broken cuts there.

Two more links that imports don't show: tests start helper scripts as processes by file name, and `tests/support`-style helpers can hold retired production code. Phase 1 found both.
