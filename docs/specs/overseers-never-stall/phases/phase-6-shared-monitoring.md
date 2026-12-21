---
---

# Phase 6 · Share monitoring and explain waits

**Goal:** Reduce repeated observation work and show why each crew is running, waiting or blocked.

**Outcome:** Anton can see which crew is next and why others are waiting. Moderate effort with risk of stale reports or excess monitoring cost.

**Files to touch**  Start under `skills/spec/tools/` unless the path starts with `skills/`. `crew/{coordinator,wait-board,wait-local,wait-project,wait-state,slot-queue}.ts`, `commands/crew/{readiness,overseer}.ts`, `runtime/{codex/worker-signals,claude/job-signals}.ts`, `skills/spec/{native-entry,oversee-crew}.md`, README and `tests/{crew-readiness.test,crew-wait-project.test}.ts`.

## Implementation guidance

Use [contract 6](../technical.md#6-shared-observation-and-measurement). Start with multiple crews in the same repository, then separate origins, homes and credentials. Share one equivalent remote observation before filtering facts for each run. Preserve independent fallback deadlines and invalidate stale views on membership or authority changes.

## Deliverables

The tasks are on the board: `phase tick overseers-never-stall 6 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Proof and handoff

Compare counts with [the baseline](../research/2026-12-20-wave-1-wait-and-admission.md) and the [two transport trials](../research/2026-12-20-wave-3-isolated-experiments.md). Measure actual starts and latency separately from queue offers. Include idle CPU and child process cleanup. Keep benchmarks outside routine gates.

Use [the fixture map](../research/2026-12-20-craft-coordinator.md), [project gates](../../_playbook/gates.md) and [release checklist](../pr-opening.md). Keep all live crews untouched during fault tests.
