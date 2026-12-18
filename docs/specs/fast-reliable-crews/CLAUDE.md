---
created: 2026-12-18T14:20:06-08:00
updated: 2026-12-18T15:06:16-08:00
status: draft
area: [tools, sub-commands, hooks]
domain: [spec-workflow, runtime-integration]
scope: [bugfix, improvement, refactor]
related:
  - overseer-delivery: Reuse worker startup, recovery, capacity and readiness decisions.
  - codex-runtime-support: Carry crew ownership and handoff across installed versions while preserving Claude Code behavior.
  - overseers-never-stall: Coordinate takeover with existing work on waiting, fairness and overseer survival.
  - fast-tests: Reuse fast checks and keep feedback inexpensive.
  - faster-execute-context: Avoid repeating worker setup and instructions.
  - safe-to-close: Reuse publication evidence for a stopped assignment.
---

# Fast, reliable parallel crews

**Start with 1, 2 and 3 in separate worktrees.** They remove ordinary formatting vetoes, recover stranded slots and transfer control. Pick within capacity. Never ask a worker to fix the shape of its final message to unlock a checkout.

## Work order

| Phase | Group | Requires | What becomes possible |
|---|---|---|---|
| [1 · Decide handoffs from verified work](phases/phase-1-verified-handoffs.md) | A | None | Finished work can move on even when its report is missing, reworded or marked final twice. |
| [2 · Release failed starts and let unrelated edits proceed](phases/phase-2-reservation-recovery.md) | B | None | A plan edit no longer strands an unrelated worker slot. |
| [3 · Transfer control with the unfinished work](phases/phase-3-overseer-transfer.md) | C | None | A fresh chat can resume an idle crew or take over on explicit instruction, with decisions and limits intact. |
| [4 · Recover a completed worker's checkout](phases/phase-4-successor-release.md) | D | 1 + 3 | A successor can recognize work already delivered by someone else and release only the matching assignment. |
| [5 · Prepare independent workers together](phases/phase-5-parallel-starts.md) | E | 2 + 3 | Independent work starts together without losing a sibling or exceeding capacity. |
| [6 · Cut repeated status and startup work](phases/phase-6-faster-reads.md) | F | None | Status, planning and lookups do less redundant work without showing stale results. |
| [7 · Shorten the agent's commands on both hosts](phases/phase-7-short-commands.md) | G | None | Teammates can use the installed plugin without copying paths, tracking versions or configuring their shell. |
| [8 · Catch repeat mistakes while editing](phases/phase-8-prevent-repeat-work.md) | F | 6 | Contributors get a specific fix when they repeat a known mistake, with no extra work in customer projects. |

As soon as both inputs are available, prioritize 4 and 5 over unrelated optimizations. They can run together. Phases 6 and 7 may start immediately in spare slots. Phase 8 follows 6 in F. This is scheduling preference. The board owns the actual edges, priority, tasks, holds and assignments. No phase depends on a deployment.

With one free slot, take the first eligible blocker in order 1, 2, 3, 4, 5. Use targeted launch if the automatic pick differs. Check the current hold before moving on. Do not reserve a slot in advance for a blocked phase.

The file lists identify ownership boundaries, not a quota. Start with the smallest failing case in each lane. Delete an existing veto or reuse an existing fact before adding a field, file or check. Leave unaffected callers alone. If a lane needs another lane’s file, coordinate ownership before either edits it and record any resulting ordering constraint on the board.

## Files

| Read | For |
|---|---|
| [Brief](product-brief.md) and [design](design.md) | Approved goals, user-visible outcomes and rejected alternatives |
| [Worker decision matrix](research/2026-12-18-worker-evidence.md) | The first reference for reporting completion, uncertainty and next action |
| [Technical contract](technical.md) and [phase entries](phases/) | State transitions, host boundaries, ownership and tests |
| [Progress](progress.md) and [PR opening](pr-opening.md) | Board pointer, branch layout, release checks and integration order |
| [Incident evidence](research/2026-12-18-wave-1-crew-evidence.md), [recovery and performance](research/2026-12-18-wave-2-recovery-boundaries.md), [fixture map](research/2026-12-18-craft-reuse.md) | Baseline measurements, affected callers, test seams and risks |
| [Code map](code-map.md) and [ledger](ledger/INDEX.md) | Files and lessons recorded during execution |

## Relationship to code

The research records 2.95.0. Read the current caller before editing. Start with the repository guidance where available and [project gates](../_playbook/gates.md). Use [the active board](progress.md) for progress. A completed implementation and verified installed behavior are separate claims.

## Author direction

> I want to prioritize removing all this unnecessary logic.

> I would like to create lint rules and, additionally to all of that, probably hooks for the model agent not to repeat these issues again so it should be part of the spec

Keep both hosts usable without manual setup. Leave the existing update process intact. Use narrow checks alongside each change. Independent review comes before execution.
