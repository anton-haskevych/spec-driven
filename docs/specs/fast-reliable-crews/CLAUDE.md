---
created: 2026-12-18T14:20:06-08:00
updated: 2026-12-18T14:20:55-08:00
status: prep
area: [tools, sub-commands, hooks]
domain: [spec-workflow, runtime-integration]
scope: [bugfix, improvement, refactor]
related:
  - overseer-delivery: Reuse worker startup, recovery, capacity and readiness decisions.
  - codex-runtime-support: Carry crew ownership and handoff across installed versions while preserving Claude Code behavior.
  - overseers-never-stall: Coordinate takeover with existing work on waiting, fairness and overseer survival.
  - fast-tests: Reuse fast checks and keep feedback inexpensive.
  - faster-execute-context: Avoid repeating worker setup and instructions.
---

# Fast, reliable parallel crews

Prep is awaiting approval of the [product brief](product-brief.md). Keep the existing work above in place. Check the shipped behavior before proposing changes.

## Scope to carry into research

> I would like to create lint rules and, additionally to all of that, probably hooks for the model agent not to repeat these issues again so it should be part of the spec

- Start with the two incidents in the brief. Cover failed preparation, a lost launch reply, worker recovery after steering, handoff before retirement when requested, and the former overseer waking after forced takeover.
- Check the short `spec` entry, automatic host and version selection, teammate updates, and release checkout freshness without disturbing local edits. Preserve running assignments across versions.
- Recheck the 2.95.0 audit against current callers. Measure repeated Git and GitHub work, named spec discovery, capacity scans, startup and hook cost, transcript reads, instruction size, import scans and CI baseline extraction.
- Evaluate lint rules for redundant stream wrappers, Unicode round trips, duplicate JSON helpers, paired Git lookups, repeated graph walks and serial independent commands. Compare native Bun support and existing helpers such as `checkoutPaths` and `runAll`. Use focused hooks for actionable feedback and behavior tests for timing, races and legitimate exceptions. Avoid blanket bans on sequential work.
