---
---

# Phase 1 · Keep a run moving after the reply

**Goal:** Start one eligible successor after the original overseer turn has ended, using explicit, revocable authority.

**Outcome:** One crew continues after the overseer finishes its reply. High effort and high risk because a stale owner must never start work.

**Files to touch**  Start under `skills/spec/tools/` unless the path starts with `skills/`. `commands/crew/{overseer,controller,pause,runtime,launch-control,launch-session}.ts`, `crew/{run-state,background-admission,coordinator-process,coordinator,run-authority}.ts`, `runtime/{crew-host,codex/ordinary-crew,codex/native-crew,claude/crew}.ts`, `sessions/own.ts` and `tests/{crew-controller.test,crew-ordinary-git}.ts`.

## Implementation guidance

Start with the [yield trace](../research/2026-12-20-wave-3-isolated-experiments.md) and [contract 1](../technical.md#1-process-and-authority). Reuse timed observation and the ordinary `commands/crew/{tick,tick-ports,tick-refill,tick-retire}.ts` path from A. Apply a one-successor limit to the delegation across retries and restarts. Keep the configured crew cap. One slot reproduces the experiment. Also prove a normal named start at the default three with only one eligible successor. Leave ambiguous cases and the PR boundary with the foreground overseer.

Wire the narrow caller through `crew/{background-enrollment,launch-recovery,launch-receipt}.ts` as well as admission and retirement. The launch closure runs after the tick releases control. Recheck the grant inside each guarded send, including after thread creation. Keep host wiring outside shared policy. Update `skills/spec/{native-entry,oversee-crew}.md` in A so both hosts explain the verified limit, when to finish the reply and when foreground waiting is still required.

Apply [the scheduling boundaries](../ledger/decision-delegated-pass.md) to 1.2–1.4. Establish membership before the first reservation. Keep the first pick and saved-checkout priority with the foreground path. Carry only the launch outcomes needed to enforce one successor here. D owns the wider scheduling result. Keep the existing lease in `runtime/legacy-writer.ts` and proof in `workspaces/interrupted-launch.ts`. Use the [caller map](../code-map.md) for the ordinary paths.

## Deliverables

The tasks are on the board: `phase tick overseers-never-stall 1 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Proof and handoff

Run `tests/crew-overseer-command.git.test.ts` for scripted Codex coverage. Its socket fixture blocks Claude. Separately exercise both actual packaged host paths in isolated homes. Verify the original turn ended before releasing the worker. Race a foreground tick, pause and resume before send, interrupt each grant transition, transfer control and lose an acknowledgement. Repeat with an older caller. Verify unsupported delegation stays visibly off after turn end. Never weaken the active-session guard.

For 1.5 extend existing cases where the failure occurs. Use barriers at the boundary and real exit only where process lifetime matters.

| Case | Evidence |
|---|---|
| Start and resume | Wake before required notes and parks land. Check the first brief. With one free place, a saved eligible checkout beats a fresh lane and consumes its row once. A full machine still records the new empty crew. |
| Pause and scope | Pause once during a blocked board read. Verify durable revocation and no later send. Distinguish a replacement owner. Leave unrelated PR drift and independent pending work untouched. |
| Lost reply | Extend `tests/crew-launch-receipt.test.ts` beyond transfer after naming. Recover a proven non-send through authorized resume. With a possible send, make a sibling eligible, restart and verify one actual submission and one charge. |
| Isolation | Stall one repository's lookup while another progresses. End a pre-send launcher and recover its place with the coordinator still serving both. |
| Interruption | Under [contract 5](../technical.md#5-interruption-and-compatibility), interrupt enrollment after binding and between manifest and revision writes. Exit before and after reservation commit and inside the affected conditional writes. Recheck the original run's pause, resume and retirement and another repository's remaining capacity. Keep live, replaced and unknown locks protected. |

E owns automatic restart of the coordinator. A must already recover its own interrupted operations on ordinary re-entry.

Use [the fixture map](../research/2026-12-20-craft-coordinator.md), [project gates](../../_playbook/gates.md) and [release checklist](../pr-opening.md). Keep all live crews untouched during fault tests.
