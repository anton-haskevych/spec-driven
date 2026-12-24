---
docs: main
board:
  record: on
pr:
  draft: false
  merge: squash
gates:
  bootstrap: bootstrap
  per-commit: per-commit
cloud:
  ready: docs/specs/_playbook/gates.md
---

# Project settings — spec-driven plugin

Plugin PRs open ready and squash-merge (one release commit per PR, as #21 and earlier landed).

Use the [project gates](gates.md) for this repository only. Use incremental types, lint and focused tests while editing.
Run `bun run verify` once at the phase boundary and reuse the result for handoff and PR opening on the same candidate.
A machine in Claude's cloud needs only what the `bootstrap` gate in [gates.md](gates.md) says, so `cloud.ready` names that file.
Routine CI runs the same quick checks. The full suite runs only when Anton asks for an audit.
