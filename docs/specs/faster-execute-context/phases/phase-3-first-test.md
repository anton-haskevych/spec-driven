---
needs: []
same-files-as: [2]
pr: A
---

# Phase 3 — Identify the first failing test during recon

**Goal:** Give reviewers a concrete first behavioral test to challenge before implementation begins.

**Outcome:** The developer gets a test proposal while the investigation is fresh. It adds a few lines to an existing note and can be revised before work starts.

**Files to touch:**
- `skills/spec/execute.md` sections 2, 3, 5 and 6
- `skills/spec/tools/tests/skill-wiring.test.ts`

## Implementation guidance

Use the [first-test example](../technical.md#3-a-test-proposal-in-the-existing-recon-note). Keep the same recon agents, testing estimate and note. Apply this to both the external exploration skill and inline recon through their common synthesis. No new command, agent, report or additional approval.

Trace a changed assertion from the original immutable proposal through the amended decomposition to the failing test. Use the focused execution wiring tests from phase 2 for the instructions and the disposable example for what actually ran. Keep any prerequisite extraction green and separate. Its passing tests cannot count as the first behavioral failure.

## Deliverables

- [ ] A code chunk's recon note gives the behavior, test location, fixture or setup gap, focused invocation and expected failing assertion. A missing harness is explicitly identified.
- [ ] A plan amendment that changes the behavior also changes the proposed test before TDD. Demonstrate that setup errors and zero discovered tests do not count as red.
- [ ] Verify both recon paths preserve independent review, test-first execution and existing gates. Task phases do not acquire code-test requirements.
