---
needs: [4b, 4f]
pr: J
---

# Phase 4h — Run an independent review panel

**Goal:** Run an independent review panel.

**Outcome:** A fresh session can turn the approved local plan into a findings-only commit.

**Files to touch:**

- `tools/runtime/codex/review-panel.ts`, `tools/runtime/codex/review-commit.ts`, `review.md` and their focused tests.

## Implementation guidance

Run the whole-spec council before the five independent specialist lenses. Keep genuine decisions and disagreements visible.

Follow the [one-session worker contract](../design.md#one-session-worker-contract). Use focused tests for this outcome and record any deferred [installed checks](../pr-opening.md#installed-acceptance-by-group).

## Deliverables

- [x] Verify fresh author separation, all reports and the actual decision before synthesis. Never count missing delegates as agreement.
- [x] Commit immutable findings only. Reject replaced evidence before writing.
