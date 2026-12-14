---
needs: []
pr: O
---

# Phase 2u — Ask, park and resolve a question once

**Goal:** Record an authorized question or park and accept the actual decision in context.

**Outcome:** The right phase waits for its answer while independent work continues. The user never copies an internal code.

**Files to touch:**

- `tools/runtime/codex/{coordination-request,question-request,board-decision}.ts`, shared question and phase operations and `tools/runtime/claude/active-answer.ts`.

## Implementation guidance

Use the existing question ID, spec, version, proposal and actor. Distinguish permission to ask or park from permission to answer. Apply [blocker isolation](../ledger/decision-blocker-isolation.md) and preserve the original gate evidence.

Follow the [worker contract](../design.md#one-session-worker-contract) and [CP1 proof requirements](../workflow-parity.md#confirmation-parity). Start with a registered regression through the highest permitted real caller. Keep [installed group O acceptance](../pr-opening.md#installed-acceptance-by-group) separate.

## Deliverables

- [x] Exercise an explicit ask and park without another permission turn. Apply a matching natural answer once, verify attribution and recover after interruption before unpark.
- [x] Reject stale or competing answers, ambiguity across identical IDs in different specs and an unauthorized respondent. Keep unanswered human gates and native prompts held.
