---
created: 2026-12-18T14:20:06-08:00
updated: 2026-12-18T14:53:35-08:00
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

Anton approved the [brief](product-brief.md) with removal of unnecessary handoff rules first. Recon is complete. Design and phases are still open.

Start with the [worker decision matrix](research/2026-12-18-worker-evidence.md). It uses the 1a handoff to separate task completion, shutdown, publication, release and permission to proceed.

1. [Incident evidence and affected callers](research/2026-12-18-wave-1-crew-evidence.md) covers the two hosts and neighboring specs.
2. [Recovery boundaries and performance baselines](research/2026-12-18-wave-2-recovery-boundaries.md) distinguishes facts we can reuse from facts the plugin does not record.
3. [Placement, test fixtures and decisions for design](research/2026-12-18-craft-reuse.md) maps the changes and their checks.

## Priorities for research

> I want to prioritize removing all this unnecessary logic.

Start with final-answer counting, mandatory `Crew:` wording and shell-history matching. Keep the information needed by the next worker and the evidence needed to release safely. Trace both hosts, including the case where a worker may push its branch but cannot merge documentation to main.

> I would like to create lint rules and, additionally to all of that, probably hooks for the model agent not to repeat these issues again so it should be part of the spec

- Prioritize safe slot recovery and transfer of ownership. Cover failed preparation, a lost launch reply, worker recovery after steering, handoff before retirement when requested, and the former overseer waking after forced takeover.
- Check the short `spec` entry separately from distribution. Prefer zero setup over identical spelling. Leave existing update mechanisms in place and verify session continuity across versions. Distinguish local checkout freshness from the installed version.
- Recheck the 2.95.0 audit against current callers. Measure repeated Git and GitHub work, named spec discovery, capacity scans, startup and hook cost, transcript reads, instruction size, import scans and CI baseline extraction.
- Evaluate lint rules for redundant stream wrappers, Unicode round trips, duplicate JSON helpers, paired Git lookups, repeated graph walks and serial independent commands. Compare native Bun support and existing helpers such as `checkoutPaths` and `runAll`. Use focused hooks for actionable feedback and behavior tests for timing, races and legitimate exceptions. Avoid blanket bans on sequential work.
