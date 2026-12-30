---
work: code
code: true
---

# Phase 2 · Carry decision context into the plan

**Goal:** Capture consequential knowledge in existing artifacts before the originating conversation ends.

**Outcome:** A worker can tell why the work matters, which constraints apply and what evidence could change the decision.

**Files to touch** (relative to `skills/spec/`)

- `card.md`, `prep.md`, `create.md`, `references/{templates,writing}.md`
- `tools/tests/{skill-wiring,workflow-parity}.test.ts`, `tools/tests/instructions.ts` and the active planning delivery tests where applicable

## Implementation guidance

Use the [fresh-worker exercise](../technical.md#fresh-worker-exercise) for both direct creation and continuation from prep. Start from the user's widest request and apply later decisions in order. Preserve requested technical work even when the short brief uses plain language. A suggestion stays a proposal until adopted. Use the declaration example from this spec whether or not the structural validator has landed. Respect how card capture handles private information.

Make the author compare the actual phase tasks, outcomes and evidence with the conversation before showing phases and before the existing save. Include the source, conditions and scope of the budget where the comparison happens. Keep the reason for comparing both workloads, the business outcome and the downstream consumer visible before optional detail. Demonstrate what changes when the comparison moves ahead of consolidation.

Use a direct link for any required research passage. Put the decision itself in the phase rather than leaving it only in a long appendix or skipped prep snapshot. Use one concise paragraph for a small example. Include a seed, a card promotion and an already prepared brief without overwriting the source or introducing a new artifact.

Check the actual content supplied by both hosts, including the currently delivered parts of planning guides. Confirm an agent following only the delivered instructions gets the capture rule before summarizing or writing. Keep existing approval stops and publication handling. Leave the fictional sample and independent expected facts available to later phases in the test fixtures.

See [release ownership and shared files](../pr-opening.md) before editing. Keep validation with the change that delivers the behavior.

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
