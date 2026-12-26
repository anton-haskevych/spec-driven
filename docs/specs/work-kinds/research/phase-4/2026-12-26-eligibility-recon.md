# Eligibility through the callers

Paths are under skills/spec/tools at 6084f96b. The checkout lacks ast-grep outline, so I surveyed exports and callers with rg.

- commands/context.ts:171 calls context/select-phase.ts:33 on the result of ready/ready-set.ts:29. The latter ranks only by progress. ready/build-order.ts:36 separately renders external waits. core/work-kind.ts:20 already provides builds. plan/join.ts:75 and plan/file-obligations.ts:15 preserve implicit waits. Compare a file plan before and after joining.
- plan/ops/live.ts:47 checks close/plan-facts.ts:40 after proving releases. graph/nodes.ts:108 sees joinedPhaseMarks from plan/state-source.ts:68 or bare progress marks at graph/nodes.ts:85. ready/refs.ts:41 expands whole targets and named ones. board/card-rows.ts:13 separately derives coverage through cards/coverage.ts:16.
- commands/crew/crew-board.ts:182 calls crew/completion.ts:73,87 before ending a run. crew/pick.ts:109 rejects task phases. tests/completion.test.ts:39 protects the publication checks. tests/close-plan-facts.test.ts:36 protects old no-code work.
- First red test in tests/close-plan-facts.test.ts expects live code plus an open ask to finish. Today every phase must pass phaseComplete. Then test check consumers, setup, old plans, named waits, migration, selection, proposals and delivery separately.
