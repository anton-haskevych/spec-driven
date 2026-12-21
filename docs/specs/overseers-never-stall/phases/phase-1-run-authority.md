---
---

# Phase 1 · Keep a run moving after the reply

**Goal:** Start one eligible successor after the original overseer turn has ended, using explicit, revocable authority.

**Outcome:** One crew continues after the overseer finishes its reply. High effort and high risk because a stale owner must never start work.

**Files to touch**  Start under `skills/spec/tools/` unless the path starts with `skills/`. `commands/crew/{overseer,controller,pause,runtime,launch-control,launch-session}.ts`, `crew/{run-state,background-admission,coordinator-process,coordinator,run-authority}.ts`, `runtime/{crew-host,codex/ordinary-crew,codex/native-crew,claude/crew}.ts`, `sessions/own.ts` and `tests/{crew-controller.test,crew-ordinary-git}.ts`.

## Implementation guidance

Start with the [yield trace](../research/2026-12-20-wave-3-isolated-experiments.md) and [contract 1](../technical.md#1-process-and-authority). Use the existing timed observation to avoid depending on phase 2. Limit the first working slice to an unambiguous successor in a verified named run with one execution slot. Keep other work on the normal foreground path. Confirm both modes cannot dispatch the same target. Stop at the existing PR boundary.

## Deliverables

The tasks are on the board: `phase tick overseers-never-stall 1 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Proof and handoff

Verify the controller has ended before releasing the first worker. Hold a competing start, pause immediately before send, replace a controller and repeat after a lost acknowledgement. Exercise Codex and Claude in isolated homes. If delegation remains unproved, keep that path disabled and record the evidence gap. Never weaken the active-session guard to make the proof pass.

Use [the fixture map](../research/2026-12-20-craft-coordinator.md), [project gates](../../_playbook/gates.md) and [release checklist](../pr-opening.md). Keep all live crews untouched during fault tests.
