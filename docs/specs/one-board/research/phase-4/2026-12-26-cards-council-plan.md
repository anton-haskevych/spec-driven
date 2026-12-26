# Phase 4 persona council on the plan (2026-12-26)

Scope covers capture, lookup and display across hosts and readers.
Architecture reviewed caller paths, layers and maintainability.
Workflow reviewed alias identity, naming and guide wiring.
Regression review covered UI, test quality and failure modes.
Inputs were the source, phase, design, technical rules and adjacent preflight with caller traces. Read-only opinions.

## Verdicts

| Question | Architecture | Workflow | Regressions |
|---|---|---|---|
| First risk | Legacy retry | Retry and prep | Check actual import and tip |
| Where to fold | Before tag grouping | Human display | Keep sheets and totals |
| How to route | Resolve filename | Keep alias identity | Update send and close tests |

## Adopted

| Change | Reason |
|---|---|
| Normalize for retry, keep promises distinct and check unchanged tip | All three traced commands/card/add.ts:40. Import intent coverage alone at tests/backlog-card.test.ts:28 misses the write |
| Prep searches complete results and only links. Duplicate capture stops | Workflow and architecture found prep.md:102 downgrades promises and idea.md:36 directs an edit |
| Keep mode names, resolve the guide and exercise both host entries. Change guard selection with the guide | Workflow traced runtime/codex/installation.ts:84, tests/codex-candidate.test.ts:94, cards/work-tag.ts:10 and scripts/phase-tests.ts:31 |
| Classify before grouping and preserve linked matches, totals, sheets, work diagnostics and origin lookup | All three found cards/cover.ts:39 needs full rows. Regression review identified the weak negative test at tests/portfolio.test.ts:167, tests/card-work.test.ts:151, and page/script.ts:24 fold identity |
| Share human fallback in checkedTable. Preserve committed paths and JSON counts | Architecture and workflow traced commands/local-progress.ts:96 and board/load.ts:190 |
| Compare card schedules within views and check two overdue phases | Regression review traced page/plan-rows.ts:29 and tests/board-rank.test.ts:17 |

## Not adopted, and why

- Reconstructing raw file history on list reads. The immutable blob evidence and archive decisions belong to migration in phase 5 (technical.md, Source evidence). Here we can check the origin and preserve local files with different words. Never archive on a list read.
