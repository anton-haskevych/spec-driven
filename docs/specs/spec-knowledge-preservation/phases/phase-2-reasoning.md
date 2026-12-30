---
work: code
code: true
---

# Phase 2 · Carry decision context into the plan

**Goal:** Capture consequential knowledge in existing artifacts before the originating conversation ends.

**Outcome:** A worker can tell why the work matters, which constraints apply and what evidence could change the decision.

**Files to touch** (relative to `skills/spec/`)

- `card.md`, `prep.md`, `create.md`, `references/{spin-off,templates,writing}.md`
- `tools/tests/{workflow-parity,public-catalog}.test.ts` and `tools/tests/fixtures/public-catalog/`

## Implementation guidance

**Left to do in PR #216 (tasks 2.5 and 2.6).** The guard of phase 1 is cut, so nothing reads a `[D1]` label any more. Take the labels and every instruction about them out of the guides, the templates and the fictional catalog, including its answers and tests. Keep *Requested deliverables* as a plain list in the user's words: the short brief leaves technical requests out, and the author compares the phases with this list. Take the wording on a requested analysis from PR #215 (`references/phases.md` and `references/without-code.md`), without its sentences about labels, and drop what `create.md` then says twice. Take nothing else from that PR. Where the text below still speaks of declarations, labels or a validator, this paragraph wins.

Use the [fresh-worker exercise](../technical.md#fresh-worker-exercise) for both direct creation and continuation from prep. Start from the user's widest request and apply later decisions in order. Preserve requested technical work even when the short brief uses plain language. A suggestion stays a proposal until adopted. Use the declaration example from this spec whether or not the structural validator has landed. Respect how card capture handles private information.

At seed creation, carry corrections and safe evidence into the existing fields before sending anything. Quote only shareable words and summarize restricted evidence safely. Before the brief approval stop, keep material technical constraints omitted from the brief in the existing stub guide. Reload them on prep continuation and prepared create, and carry them into the full guide and phase before replacing the stub. Exercise a fresh continuation with no card, research or chat, and a separate seed-to-prep read with private detail excluded.

Make the author compare the actual phase tasks, outcomes and evidence with the conversation before showing phases and before the existing save. Include the source, conditions and scope of the budget where the comparison happens. Keep the reason for comparing both workloads, the business outcome and the downstream consumer visible before optional detail. Demonstrate what changes when the comparison moves ahead of consolidation.

Use the [opening paragraph example](../technical.md#what-reaches-the-worker) with a direct link for required evidence and an optional background link. Keep a small example to one concise paragraph. Include a seed, a card promotion and an already prepared brief without overwriting the source or introducing a new artifact. Include a requested comparison as the final design result with no assumed implementation. Check the assembled file-only plan through the existing combined doctor step.

Check the actual content supplied by both hosts, including the currently delivered parts of planning guides. Confirm an agent following only the delivered instructions gets the capture rule before summarizing or writing. Keep existing approval stops and publication handling. Leave the fictional sample and independent expected facts available to later phases in the test fixtures.

See [release ownership and shared files](../pr-opening.md) before editing. Keep validation with the change that delivers the behavior.

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
