# Owner preflight · 2026-12-13

## Findings that change the plan

1. runtime/codex/board-invocation.ts:73–90 accepts a mode, which does not identify a task. Require an unambiguous representation of every field for direct edits. Preserve the existing preview for unspecified choices. Never manufacture the immediate reply.
2. runtime/codex/board-end.ts:89–103 derives registration authority from a reply. Reuse its session checks with original request evidence on the direct path. Protect fields and existing registrations.
3. runtime/codex/plan-apply.ts:207–234 is its own entry. A generic create cannot establish a draft path. Require a scoped apply, and verify original evidence in plan-attempt.ts before reconciliation.
4. commands/observe-spec.ts:43–58 uses portfolio state for context. Narrow only explicit local file status. Keep cached record faults, ambiguous targets, frozen target and joined checks.

## Clean code

| Rule | Effect |
|---|---|
| Names and commands | Distinguish preview from explicit effect at board-invocation.ts:150. |
| Functions and data | Keep request rendering pure, separate from the board host. |
| Comments and classes | Inert |
| Errors and boundaries | Preserve pending-end at coordination-request.ts:149. |
| Tests and simple design | Test externally observed sends in board-command-fixture.ts:22. |

## Architecture

| Rule | Effect |
|---|---|
| Dependencies and layers | Shared intent policy receives plain fields. Active capture remains an adapter (active-capture.ts:393). |
| Cohesion and coupling | Reuse paired-plan.ts:147 and avoid another writer. |
| External tests | Verify status through runtime/codex/observe.ts:34. |

## SOLID

| Rule | Effect |
|---|---|
| SRP | Host observes text. Board writer owns changes. |
| OCP | Explicit allowlist for new operation types in board-invocation-target.ts:9. |
| LSP | Inert |
| ISP and DIP | Keep current BoardReaders ports in board-host.ts:20. |

## Domain

| Rule | Effect |
|---|---|
| Language and identity | Exact task, phase and ordered args per phase-structure.ts:69. |
| Aggregate and repository | Keep one transition and a separately verified deletion at plan-apply.ts:149. |
| Factories and policy | Reuse boardCommands and seedBoardAction, record-plan-changes.git.test.ts:129. |
| Events | Inert |
| Context and wire | Keep legacy receipts readable at plan-attempt.ts:36. |
| Assertions | Reject ambiguity before consuming the selected turn. |

## Amendments

The tripwire in tests/real-git/fast-tier.ts:10 catches Git, not host discovery. Verify the preload guard separately. Add registered typed cases instead of mixed-host helpers. Keep oversized board-end unchanged by moving the decision predicate out if needed. Verify registration and stub recovery with lost sends.

## Defaults applied

Require exact scoped arguments. Destructive operations and ambiguous changes retain a genuine decision. Public routes stay closed.

## Forks for you

None.
