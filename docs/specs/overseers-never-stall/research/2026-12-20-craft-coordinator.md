---
date: 2026-12-20
lens: craft
slug: coordinator
brief: product-brief.md
---

# Keep the coordinator small

*Immutable research for the [approved brief](../product-brief.md). Paths start at `skills/spec/tools/` unless otherwise stated.*

## Placement and reuse

Source at 8b7a5e95. These are candidate homes for creation. The important constraint is that the scheduling policy remains independent of host protocols and transcripts (`tests/runtime-boundaries.test.ts:10–47`). Installed code must resolve from shipped files and built-ins (`tests/packaged-imports.test.ts:7–29`).

| Concern | Existing exemplar | Placement if a new module is needed |
|---|---|---|
| Child startup and current process | `page/process.ts:81–101,112–152`, `page/serve.ts:20–53` | `crew/coordinator-process.ts` for admission and cleanup, `crew/coordinator.ts` for the clock and loop. Reuse the launcher's confirmation pattern. Exclude page ports and answer handlers. |
| Run scope | `crew/worker-authority.ts:15–32`, `crew/run-state.ts:102–122` | `crew/run-authority.ts` for typed run and effect checks. Keep controller, run and assignment identities separate. |
| Events | `crew/wait-loop.ts:14–55`, `crew/wait-state.ts:9–24` | `crew/wait-signals.ts` for filtering. Host operations belong in `runtime/codex/worker-signals.ts` and `runtime/claude/job-signals.ts`. |
| Capacity | `crew/reservations.ts:20–65`, `crew/managed-run-capacity.ts:16–60` | `crew/slot-queue.ts` for pure turn selection and `crew/slot-store.ts` for conditional persistence. Keep message evidence beside its assignment. |
| Dispatch | `commands/crew/tick.ts:59–89`, `tick-ports.ts:26–44` in the same directory | `commands/crew/scheduled-tick.ts` can supply restricted run-specific ports. Share existing selection, placement and close-out. Extract the decision before rendering text. |

## Fixtures and costs

- Extend `tests/crew-controller.test.ts:14–75` and `crew-targeted.test.ts:240–283` for authority changes during an operation. Use barriers for races, a real process exit for dead writers. Keep isolated two-phase acceptance with the actual packaged entry, following `tests/crew-ordinary-git.ts`. A test-only controller cannot establish independent scheduling.
- Reuse `tests/crew-wait-native.test.ts:11–36`, `crew-wait-project.test.ts:17–49`, `crew-edit-wait.test.ts:57–106` and `fake-clock.ts` for duplicate, missing and delayed hints. Use real sockets only for connection and process-lifetime behavior.
- Keep queue policy in small table tests beside `tests/crew-readiness.test.ts:105–152`. Use `tests/crew-parallel.test.ts:45–76` and `crew-ordinary-capacity.test.ts:296–332` to distinguish selection from reservation. Observe child starts independently of selected rows.
- `tests/crew-worker-restart.test.ts:141–146` interrupts a steer. `tests/crew-followup.test.ts:107–146` stubs resume capacity. Extend these for the two resume interruption windows and a delayed old reader. Rehearse mixed processes only when the boundary matters.
- Use [the quick gate](../../_playbook/gates.md) with a focused indirect caller where automatic selection misses it. Keep integration experiments in their owning work. No standing full-suite requirement.

## Choices for creation

Set the boundary between an authenticated interactive action and a bounded coordinator action. Decide how the queue reconciles linked attempts, what happens across versions and who restarts a failed coordinator. Reuse existing clock, snapshot and admission code before introducing new services. Keep event delivery, host invocation and worker recovery independently testable.
