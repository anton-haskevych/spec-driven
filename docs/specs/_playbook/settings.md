---
docs: main
board:
  record: on
pr:
  draft: false
  merge: squash
gates:
  per-commit: per-commit
---

# Project settings — spec-driven plugin

Plugin PRs open ready and squash-merge (one release commit per PR, as #21 and earlier landed).

Each commit runs `bun check`, `bun lint` and the Git-free `bun run test:fast` gate. The PR gate and CI run `bun test`, `bun check` and `bun lint`.
