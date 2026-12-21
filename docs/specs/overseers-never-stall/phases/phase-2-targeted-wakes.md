---
---

# Phase 2 · Wake only the affected crews

**Goal:** Detect actionable state changes without relying on a model to remember the next wait.

**Outcome:** The relevant crew reacts promptly and a missed signal can be recovered. Moderate effort with risk of silent stalls or repeated interruptions.

**Files to touch**  Start under `skills/spec/tools/` unless the path starts with `skills/`. `commands/crew/wait.ts`, `crew/{wait-loop,wait-state,wait-local,wait-board,wait-project,wait-signals,roster}.ts`, `runtime/codex/{probe-rpc,worker-signals}.ts`, `runtime/claude/{job-inventory,job-signals}.ts` and `tests/{crew-wait-native.test,crew-wait-project.test,crew-edit-wait.test}.ts`.

## Implementation guidance

Use [contract 2](../technical.md#2-signals-and-decisions) and [the host evidence](../research/2026-12-20-wave-2-signals-and-demand.md). Save handled facts only after the decision. Send a scoped recheck hint on the private socket and retain independent timed observations. Publish a typed reason to the coordinator. Expose the capacity hint input to C without writing its queue.

## Deliverables

The tasks are on the board: `phase tick overseers-never-stall 2 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Proof and handoff

Prove unrelated turns and routine task progress do not wake another model. Test a terminal worker already present on the first sample, remote review without a worker, a board change outside a named crew and an unknown worker. Release a claim after selection but before saving handled facts. Suppress its hint and verify one fallback action. Count actual notices separately from raw frames. Do not bind a general-purpose command server.

Use [the fixture map](../research/2026-12-20-craft-coordinator.md), [project gates](../../_playbook/gates.md) and [release checklist](../pr-opening.md). Keep all live crews untouched during fault tests.
