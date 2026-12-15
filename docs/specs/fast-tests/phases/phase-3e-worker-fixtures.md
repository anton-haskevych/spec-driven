---
needs: [3d]
pr: C
---

# Phase 3e — Start worker tests at the state they need

**Goal:** Exercise refusal and recovery decisions without paying for an entire launch every time.

**Outcome:** Worker cases start from fresh owned, pending or delivered state. Invalid fixtures could bypass the real transition.

**Files to touch:**
- `tests/owned-worker-fixture.ts`, `tests/crew-worker-lifecycle-fixture.ts`, `tests/crew-delivery-archive-fixture.ts`
- Their archive, control, dispatch, delivery, cleanup and restart cases, plus existing typed factories

## Implementation guidance

Measure setup separately from the decision. Start with repeated approval and dispatch in archive refusals. Derive small typed factories for distinct reachable states and compare their observable state against a real transition. Use fresh identifiers and per-test mutable state. Do not derive the expected answer from the implementation under test.

## Deliverables

- [ ] Prove each seeded state can be reached through the normal caller. Retain real coverage for materially different transitions, disconnects, persistence and recovery.
- [ ] Move independent refusal variants onto typed inputs. Check unchanged reservations, no unexpected sends and correct ownership or capacity on rejection.
- [ ] Show a duplicate dispatch and an early release fail. Run cases independently and together, measure savings and update the checklist.

## Phase-local notes

Keep process evidence when the process boundary is what makes the behavior meaningful.

Follow the [batch checks](../technical.md#6-batch-checks). Paths above start at `skills/spec/tools/` unless marked as repo paths.
