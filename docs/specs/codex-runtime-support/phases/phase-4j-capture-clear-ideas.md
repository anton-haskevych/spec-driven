---
needs: []
pr: I
---

# Phase 4j — Capture a clear idea and start requested prep

**Goal:** Use a clear idea request once in its authorized store.

**Outcome:** A local idea or authorized card is saved once. Explicit prep of an identified saved idea reaches the brief without a code.

**Files to touch:**

- `idea.md`, `prep.md`, `tools/runtime/codex/{planning-request,author-review-cycle,idea-request,card-source-request}.ts` and the file and card callers.

## Implementation guidance

Compare idea.md opening guidance in both baselines. Preserve the exact quoted text, origin, actor, coverage and duplicate checks. Capture alone cannot start prep. Revalidate the saved source before promotion. Keep the brief stop with 4l.

Follow the [worker contract](../design.md#one-session-worker-contract) and [CP1 proof requirements](../workflow-parity.md#confirmation-parity). Start with a registered regression through the highest permitted real caller. Keep [installed group I acceptance](../pr-opening.md#installed-acceptance-by-group) separate.

## Deliverables

- [x] Exercise clear local capture, authorized card capture and explicit saved-idea prep without a second turn. Recover a lost acknowledgement without another entry.
- [x] Ask about genuinely ambiguous text, target or intent. Preserve distinct edit, close, drop and archive choices. Reject stale content, conflicting duplicates and missing authority.
