---
kind: gotcha
applies-to: [phase 6]
superseded-by: decision-a-revision-is-saved-as-steps
created: 2026-12-29T20:12:32-08:00
---

# A row in `CHANGE_KINDS` doesn't yet say everything a plan revision needs

Phase 4a put what is asked about a kind of saved change into `record/change-kinds.ts`. A kind without a row or without a planner doesn't compile. Three things stay open for `revise`:

- **Several specs.** `about` knows "spec" and "card", and `namedSpec` answers with one. A new value stops `affectsSpec` (`close/board.ts`) from compiling, and nothing else. Extend `namedSpec` for the others: `specOf` in `record/next-group.ts`, `aboutSpec`, `sync/publish-live.ts` and `sync/give-back.ts`. `droppedNews` (`sync/send.ts`), `plan/displaced-changes.ts` and `plan/revision/authority.ts` read `args.spec` themselves.
- **500 operations.** No kind sets `mostOps` yet, so no test shows that every place asks for it. Save, show, hold behind another change and send one revision with 51 operations. All of them go through `planSaved` (`record/plan-writes.ts`).
- **Words.** `changeWords` prints a list of objects as `[object Object]`.

See the [council](../research/phase-4a/2026-12-29-change-kinds-council-plan.md).
