# Phase 5 caller trace

- commands/list.ts:38–50 sends plain list through displayBoard and table requests through portfolioTable. Both table and board/focus.ts:46 use portfolio/rows.ts:51. Keep ordering, filtering and progress data.
- commands/origin-status.ts:144, commands/local-progress.ts:63 and context/packs.ts:86 share context/status-table.ts:25. Preserve the four columns, source boundaries and pack budget.
- board/lanes.ts:47 filters finished specs before readySet. context/select-phase.ts:13 and commands/context.ts:174 require a named open follow-up. Test both views of a newly read closed plan and a named completion.
- page/phases.ts:13 consumes board/card-rows.ts:14 and cards/coverage.ts:16. First red case in tests/page-model.test.ts uses the existing released c92 fixture. Its square is live but its stage still says deployed. Also check merged and completed non-shipping squares independently.
- Existing fixtures cover cards, board placement, local and published reads. No real Git required. The outline CLI is absent, so the export inventory came from source search.
