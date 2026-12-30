---
needs: []
pr: J
work: code
code: true
---

# Phase 4a — One row for each kind of saved change

**Goal:** Everything the sender, the news and the starts ask about a kind of saved change is in one row.

**Outcome:** Nobody notices anything. A new kind of saved change can't be half known any more, which would lose it without a word. Low risk.

**Files to touch:**
- `skills/spec/tools/record/change-kinds.ts` (new)
- `skills/spec/tools/record/{unsent,next-group,change-words,plan-writes,save-change,with-unsent}.ts`
- `skills/spec/tools/sync/{send,publish-live,give-back}.ts`
- `skills/spec/tools/plan/{intents,send-first,record-send}.ts`, `plan/ops/field.ts`
- `skills/spec/tools/cards/intents.ts`
- `skills/spec/tools/close/board.ts`

## Implementation guidance

Read "One row for each kind" in [Plan changes through the hub](../technical.md#plan-changes-through-the-hub).

A row answers: is it kept when it has no place, how many operations may it have, does it name a spec or a card, and how is it called for people. Having a row is the answer to "is it tried again after a version that didn't know it". Behavior stays the same. The three answers to "which spec is this about" differ on cards today: `affectsSpec` counts them, the other two don't. Keep each caller's answer, phase 5 changes the start's.

Plain data only. `record/unsent.ts` may not reach planners or Git, and a test checks that.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
