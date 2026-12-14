---
needs: []
pr: P
---

# Phase 2r — Record supported progress in the current turn

**Goal:** Apply an explicit update or a worker’s evidenced completion without another user turn.

**Outcome:** The authoritative file or joined task records the correct editor and evidence once.

**Files to touch:**

- `execute.md`, `update.md`, `tools/runtime/codex/{coordination-request,managed-invocation,phase-dispatch,native-update,joined-update,phase-binding,native-pickup,tick-recovery}.ts` and the paired update caller.

## Implementation guidance

Compare execute’s per-unit cycle and update §4 on both baselines. Follow `runCoordinationRequest` through the selected route. Verify current task, owner, active turn, evidence, version and writer. Do not require the worker’s own turn to have already ended. Coordinate the common worker path with 3gc.

Follow the [worker contract](../design.md#one-session-worker-contract) and [CP1 proof requirements](../workflow-parity.md#confirmation-parity). Start with a registered regression through the highest permitted real caller. Keep [installed group P acceptance](../pr-opening.md#installed-acceptance-by-group) separate.

## Deliverables

- [x] Exercise local and joined updates and a worker recording its own completed task in the same turn. Assert one attributed change and exact readback without a second update question.
- [x] Reject unsupported ticks, missing gate evidence and changed versions. Prove recovery reads without sending, preserves unresolved work and never repeats a completed write.

## Private implementation

See the [caller evidence](../research/phase-2r/2026-12-13-progress-results.md) and [replay constraint](../ledger/gotcha-progress-replay.md). Group P installed acceptance, combined crew verification, promotion and public shipping remain separate.
