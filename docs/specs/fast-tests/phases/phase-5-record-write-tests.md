---
needs: [3a]
pr: C
---

# Phase 5 — Record-writing commands

**Goal:** Prove the effects of card, question, plan, field and session changes without repeating full command setup.

**Outcome:** Record-writing decisions stay fast while preserving user edits, actor identity and retry semantics.

**Files to touch:**
- `tests/{card-command,card-load-command,question-command,record-plan-changes,spec-field-commands,session-command,session-stamp-command,plan-command}.git.test.ts` and their fast siblings
- `tests/{fake-record,fake-ref,record-factories,command-deps}.ts`

## Implementation guidance

Prioritize record-plan-changes and spec-field-commands by current cost. Seed one linked pair of fake record ports with `seedRecord` and `joinedDocs`. Use `joinedFiles` for checkout prose. Read through `docOf`, `recordPhaseOf` and `commitLog`. Use independent expectations. Share the fake record between sessions inside one case only.

## Deliverables

- [x] Check the card-load parse duplication against card-load.test.ts, preserve the single-commit outcome and cover card and question behavior.
- [x] Test plan changes and field writes on fake record or land inputs where adequate. Keep real interrupted publication and actor recovery when their effects depend on the boundary.
- [x] Cover session registration, stamping, plan changes, offline outcomes and races. Exercise `racerBeforeNextPush` and verify an unrelated edit survives. Update lock and timings.

## Delivery

[PR #85](https://github.com/anton-haskevych/spec-driven/pull/85) · Joined records and explicit retry timing cover editing decisions. The race check preserves the competing edit. Interrupted publication still uses real Git. See [measurements](../research/2026-12-14-local-handoff.md) and [hosted results](../pr-opening.md#group-results).

## Phase-local notes

Follow the [batch checks](../technical.md#6-batch-checks). Paths above start at `skills/spec/tools/` unless marked as repo paths.
