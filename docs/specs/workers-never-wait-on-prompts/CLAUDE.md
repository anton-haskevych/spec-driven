---
created: 2026-12-24T20:11:32-08:00
updated: 2026-12-24T20:24:11-08:00
status: draft
area: [tools, sub-commands, tests]
domain: [spec-workflow, runtime-integration]
scope: [improvement]
related:
  - cloud-workers: starts the workers in Claude's cloud that must not stop on a prompt either
  - dead-workers-never-block: owns the rule for when a worker has ended; a waiting worker is not an ended one
  - safe-to-close: also edits hooks/hooks.json
---

# Workers Never Wait On Prompts Spec

The plugin answers yes when Claude Code asks whether a command may run, so no worker waits for a person.

## Files

| File | Purpose |
|------|---------|
| `product-brief.md` | Business intent, in Anton's words |
| `design.md` | The one rule, decisions, edge cases |
| `technical.md` | The hook: when it answers, wiring, tests |
| `progress.md` | Stub: the plan lives on the board's record |
| `pr-opening.md` | PR-readiness gate |
| `code-map.md` | Load-bearing files |
| `phases/` | Per-phase detail |
| `ledger/INDEX.md` | Learnings, scan first |
| `research/` | What was tried and read on 2026-12-24 |

## Relationship to code

A design document, not a mirror. Ground truth: `hooks/hooks.json`, `README.md`.
