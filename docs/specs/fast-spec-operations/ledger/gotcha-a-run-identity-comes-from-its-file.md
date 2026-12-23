---
kind: gotcha
applies-to: [phase 4, 5]
created: 2026-12-23T00:48:49-08:00
---

# A run's identity comes from its file, and every reservation is signed with it

`generation` in a reservation is a hash over the run's start, runner, spec, computer and identity. Compute it with `runIdentity` only. A different value means that nobody can close the worker, and all reservations of one run must have the same one.

The identity is `codex` for a crew that Codex started, else the first Claude overseer's session id. Runs that moved to Codex before this release were signed with `codex` although Claude started them. Their files have `generation-owner` but no `run-identity`. The import in phase 5 must keep that.
