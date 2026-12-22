---
kind: decision
applies-to: [phase 4+]
created: 2026-12-21T19:22:45-08:00
---

# Dependents wait on landed commits, not on launch rows

`waitsOnOpenLane` is the only gate before a dependent phase, and an empty row list means go. A phase has landed when nothing holds it and every task commit plus its closed launch's own commits are on the shared branch. One recorded commit is not enough: `recordedCommit` returns the last one in list order, and a fix can follow the last tick.

A done phase with neither commits nor a closed launch counts as landed, or older plans would block forever. Never wait on the mere existence of a release fact.
