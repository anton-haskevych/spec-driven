---
needs: []
pr: P
---

# Phase 2q — Resume by intent and execute directly

**Goal:** Preserve the difference between orientation and execution.

**Outcome:** Direct execute starts the selected work. Interactive resume waits for an intelligible chunk choice without requiring a prescribed phrase.

**Files to touch:**

- `execute.md`, `resume.md`, `tools/runtime/codex/{native-pickup,phase-pickup,active-capture}.ts`, `tools/hooks/managed-feedback.ts` and `tools/runtime/claude/pickup-authority.ts`.

## Implementation guidance

Compare execute §0 and resume Stages A and B on both baselines. Bind the latest proposal and its user response to the current session and plan. Recheck claims, participation, readiness and placement for the chosen chunk. Coordinate capture with 3p.

Follow the [worker contract](../design.md#one-session-worker-contract) and [CP1 proof requirements](../workflow-parity.md#confirmation-parity). Start with a registered regression through the highest permitted real caller. Keep [installed group P acceptance](../pr-opening.md#installed-acceptance-by-group) separate.

## Deliverables

- [x] Verify direct execute without a Stage A stop. On interactive resume show orientation first, then accept natural assent, a phase reference or a clear alternative and load the chosen chunk once.
- [x] Keep discussion, ambiguous replies, an obsolete offer, paused work and uncertain ownership from starting work. Do not infer sync, takeover or publication authority.

[Private caller evidence and installed gaps](../research/phase-2q/2026-12-13-pickup-results.md) · rank 40, group P.
