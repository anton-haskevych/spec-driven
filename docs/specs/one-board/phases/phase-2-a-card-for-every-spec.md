# Phase 2 — Every open spec has an open card

**Goal:** No open spec is without an open card.

**Outcome:** Everything being worked on can be found on the board as a card. Closing a card too early no longer hides the work.

**Files to touch:**
- skills/spec/tools/cards/{spec-card,plans,close,cover}.ts
- skills/spec/tools/cards/{intents,attention,check}.ts
- skills/spec/tools/commands/card/{edit,close,send}.ts
- skills/spec/tools/{plan/intents,plan/ops/field,commands/spec-status,commands/spec-field-write}.ts
- skills/spec/tools/{sync/sender-ports,sync/send,record/next-group,hub/schema}.ts
- skills/spec/tools/board/{card-rows,render}.ts
- skills/spec/tools/doctor/cards.ts
- skills/spec/prep.md

## Implementation guidance

Exercise the real sender path including older writer handover, main-only retry, reopening and a 25-spec close. See technical.md under Sending a coverage change.

Start with the pure `missingSpecCards`. Follow technical.md for the local save, confirmed change and follow-up edit. A done card cannot stand for open work. Include the prep path and repeated close suggestion in the tests. Supply the coverage function for phase 1 to connect to upkeep in this PR.

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
