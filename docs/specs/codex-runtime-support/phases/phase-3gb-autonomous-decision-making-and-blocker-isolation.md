---
needs: [2e, 3e]
pr: W
---

# Phase 3gb — Autonomous decision-making and blocker isolation

**Goal:** Let the overseer resolve engineering choices and continue unaffected work immediately when a decision is pending.

**Outcome:** The overseer decides within its authority and keeps eligible work moving while the smallest dependent piece waits for Anton.

**Files to touch:**
- `tools/crew/{managed-worker-question,managed-check,managed-tick-picks}.ts`, `tools/runtime/codex/worker-decision.ts`, existing phase and question operations, `oversee-crew.md` and their callers and tests.

## Implementation guidance

Apply [the decision policy](../ledger/decision-blocker-isolation.md). Reuse the existing questions, phase operations, verified worker turns and attention reports. Handle routine engineering decisions immediately and use the council for difficult ones. Only a decision already delegated with an intervention window gets a three-minute deadline. Continue independent work from the moment a question arises.

Test the existing decision and scheduling callers with an injected clock. Cover a timely reply, 179 seconds, exactly 180 seconds, changing the proposal, revocation, restart and racing ticks. The overseer can resolve a still-delegated decision once. Human-only work remains blocked at every time. A missing or replaced native prompt cannot inherit an answer.

Use a partly blocked phase to prove that independent work lands, only genuinely dependent work waits, and the answer resumes the outstanding piece once. Hold the slot while the original worker is still live. Use controlled host adapters at the external boundary. This phase can start on 2e and 3e without a new installed crew. Phase 3h connects the actual crew cycle. Phase 3j scales the same rules across the board.

Follow the [one-session worker contract](../design.md#one-session-worker-contract). The phase owner wires the real callers, registers the tests and verifies the combined result before handoff. Leave unavailable [installed checks](../pr-opening.md#installed-acceptance-by-group) pending.

## Deliverables

- [x] Route real worker decisions through the shared policy. Use a durable three-minute intervention window only for explicitly delegated choices. Verify immediate decisions, a timely reply, expiry, restart and a withdrawn delegation without duplicate action.
- [x] Isolate the blocked work, preserve dependencies and keep independent work eligible through the actual scheduling path. Verify native attention, one notification, safe recovery from a changed prompt and exactly one continuation after a valid answer.
