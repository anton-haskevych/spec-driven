---
needs: [2e]
pr: O
---

# Phase 2i — Resolve a board question by ID

**Goal:** Resolve a board question by ID.

**Outcome:** A task retains its source, answer and parking history as the plan changes.

**Files to touch:**

- `tools/runtime/codex/question-request.ts`, `tools/runtime/codex/registered-question.ts`, `tools/runtime/codex/card-source-request.ts` and their focused tests.

## Implementation guidance

Use existing card and question commands. Keep gate decisions separate from ordinary answers.

Follow the [one-session worker contract](../design.md#one-session-worker-contract). Use focused tests for this outcome and record any deferred [installed checks](../pr-opening.md#installed-acceptance-by-group).

## Deliverables

- [x] Bind card changes, sources, question listing and answers to the current ID, actor and version.
- [x] Park and unpark against the exact question. Reject stale answers or attempts to act for another editor.
