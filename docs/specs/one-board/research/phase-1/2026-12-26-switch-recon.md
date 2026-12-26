# Phase 1 at dfc44e1b

Paths start in skills/spec/tools. The first regression test adds PR settings to an origin-backed nested project with a file plan. Both readers should return main and an enabled board. playbook/settings.ts:85-114 currently falls back to branch for any settings file without a board key, any file plan, or any nested root without its own .git.

- dispatch.ts:136 → plan/upkeep-soon.ts:21 checks checkout eligibility. plan/board-upkeep.ts:43-59 pins published settings on each attempt, rechecks the tip and writer, and calls writeRecord. Lines 83-102 check again before landing banners.
- commands/join.ts:61-76 and commands/plan.ts:73-90 both call plan/board-base.ts:20 before plan/new-spec.ts:23. The latter already handles exports, card refusal and status. Keep it.
- tests/settings.test.ts:73 covers a plain directory. tests/board-upkeep.test.ts:28-48 checks join eligibility only. Exercise equivalent disk and committed inputs with stubRunner and committedDocs, and assert persisted pairs and unchanged work with fakeRecord.
