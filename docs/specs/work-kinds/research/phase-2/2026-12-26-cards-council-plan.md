# Phase 2 council on card kinds

Scope covers reserved tags from capture to delayed edits and derived list rows.
The wire reviewer traced layers and older senders. The coverage reviewer checked stage ownership and maintainability. The test reviewer checked import boundaries and silent failures. Each read the source before reviewing the adjacent preflight and phase plan.

## Verdicts and adopted changes

| Review | Decision and evidence at ab7f76a2 |
| --- | --- |
| Wire | Keep the existing card shape. Use a new command for work edits, reserved tag mutations and subsequent dependent edits. An unknown command holds no card path in record/next-group.ts:47–55. Test a delayed close. |
| Coverage | Reuse cards/attention.ts:30 for ranges and plan/phase-stage.ts:20 for built code. Skip retired phases and missing file entries. Check joined covers on add as edit does in commands/card/edit.ts:80. |
| Tests | Validate creation in cards/plans.ts:82 for backlog import too. Check incoming bulk load cards directly. Reject work on source, which shares flags in commands/card/edit.ts:34. |

## Not adopted

Do not add work validation to doctor via cards/check.ts:19. A closed card cannot be edited and remains readable. Leave page grouping for phase 5, whose file list includes page/plan-rows.ts. The queue decoder already compares complete intents in plan/intents.ts:46, so dropped keys would prevent replay.
