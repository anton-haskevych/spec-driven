---
---

# Phase 4 · Automate routine crew scheduling

**Goal:** Connect wake-ups and fair admission to the ordinary scheduler, keeping judgment with the overseer.

**Outcome:** Crews keep filling eligible places without routine model turns. High effort with risk of duplicate work or crossing an approval boundary.

**Files to touch**  Start under `skills/spec/tools/` unless the path starts with `skills/`. `commands/crew/{scheduled-tick,tick,tick-ports,tick-close,tick-refill,launch-session,targeted-launch,delivery}.ts`, `crew/{coordinator,pick,ordinary-picks,retirement}.ts`, `runtime/crew-host.ts`, `skills/spec/{SKILL,native-entry,oversee-crew,crew-brief}.md` and `tests/{crew-parallel.test,crew-ordinary-git,crew-native-host.test}.ts`.

## Implementation guidance

Verify B and C reached the same integration branch before editing. Follow [contract 4](../technical.md#4-routine-scheduling-and-escalation). Feed a verified opportunity into current selection. The existing explicit user request bounds what automatic work may start. Keep one trigger path for coordinator and foreground callers. Recheck policy at dispatch after any long operation.

## Deliverables

The tasks are on the board: `phase tick overseers-never-stall 4 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Proof and handoff

Include workers on unrelated projects, a decision on a sibling lane, an external merge, a pending hold and a quiet long-running test. A task completion may require no launch at all. Verify actual worker IDs and claims. Never use absence of an active job as the sole completion rule.

Use [the fixture map](../research/2026-12-20-craft-coordinator.md), [project gates](../../_playbook/gates.md) and [release checklist](../pr-opening.md). Keep all live crews untouched during fault tests.
