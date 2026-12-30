# Phase 6a recon: new plans save here, reads under a second (2026-12-29)

Source of record, do not edit. Two explorers (callers and tests, read path), then checked by the worker. Paths are relative to `skills/spec/tools/`. Checked at 7bb2a3a3b.

## Seam 1: a new plan and a session's document (7.2)

`plan apply` → `applyDraft` (`commands/plan.ts:78`) → `boardBase` asks origin for main (`plan/board-base.ts:16`) → `newSpecPlan` → `writeRecord` fetches and pushes → `progress.md` → readiness.
`session register` → `bringMainFolder` (`commands/session.ts:37`) → `boardBase` → `stampSession` → `writeRecord`. `session end` writes directly too, unless changes wait. `finish` already ends later (`commands/finish.ts:100`).

| Fact | Where |
|---|---|
| The push is not the only wait. `boardBase` asks origin for main before it | `plan/board-base.ts:16` |
| A project without a board has nothing to save on: `saveChange` refuses, and readers answer "none" | `record/save-change.ts:68`, `record/read.ts` `sharedRead` |
| A planner that answers `unchanged` is dropped without a word. Two computers that write the same new spec would lose the second plan silently | `record/next-group.ts:92`, `plan/new-spec.ts:32` |
| After such a loss, later edits and ticks would reach the other person's plan. `taken` prevents that for numbers of new phases, by exact path | `next-group.ts:58`, `plan/ops/placed.ts:26` |
| A new plan can bring a card, whose number is chosen again at delivery. A later edit of that card would then reach another card | `cards/spec-card.ts:60` |
| Waits of the draft are checked in the planner. A join already lands without that check | `plan/new-spec.ts:37` |
| A planner gets the arguments and the actor, not the facts about the session | `record/next-group.ts:12` |
| A registration names the plan version. Stamped at delivery it would name a newer one than the session saw | `sessions/stamp.ts:65` |
| A saved change of kind `spec` counts at starts, at `close-check` and at completion | `close/board.ts:39`, `crew/publication.ts:27` |
| `session` has `needs: "none"`, so nobody made sure that the board was read | `dispatch.ts:128` |
| Removing a session's document after everything it saved exists already | `sync/give-back.ts:59` |

## Seam 2: list, plan show and the preview (6a.1)

Copy of the real hub, CRM, 71 worktrees, 551 specs, load 7 to 9. `plan show` 1.7 to 1.9 s, `list` 2.3 s. From one CPU profile each, inclusive times:

| Where | show | list |
|---|---|---|
| Bodies of main's documents nobody reads. `technical.md` and `design.md` are 16 of 44 MB | 162 ms | 445 ms |
| Git, 17 to 20 calls one after the other. Asked twice: main's tip and whether it is here, the folder's prefix, the list of worktrees | 461 ms | 276 ms |
| All paths searched per spec for questions and PR documents | ~130 ms | ~110 ms |
| `isArchivedPr` builds 27 names for each pair of PR document and PR | ~25 ms | 155 ms |
| `Intl.DurationFormat` made when `board/cells.ts` loads, in every command | 76 ms | not seen |
| The same board document parsed again, up to three times | not split | not split |

- Reading all board documents takes 12 ms by itself, and parsing them 11 ms. `confirmedIn` is not where the time goes.
- The high system time is Git's (5 of 5.2 s): the process itself used 0.25 s. It runs on several cores and doesn't add to the wait in that proportion.

## Reuse

`saveChangeOf`, `CHANGE_KINDS`, `settledArgs`, `taken`, `endLater`, `askOriginOnce`, `ReadingPlans` (names whose bodies are wanted), `fakeCheckout`, `offline()` in `plan-revision-saved.test.ts`.

## Testing

- First test, in a new `new-plan-saved.test.ts`: with a board in the hub and GitHub silent, `plan apply` answers, `plan show` has the plan, and no remote word was run. Expected failure today: `Can't reach origin`. Focused: `bun test ./skills/spec/tools/tests/new-plan-saved.test.ts`.
- Then: the same spec from two computers keeps the second plan whole and its later tick doesn't reach the first.
- `new-spec-plan.test.ts` starts without a board, so it covers the first write of a project.
- `plan-command.git.test.ts`, `session-command.git.test.ts` and `session-command.test.ts` pin today's words.
- Speed has no test of its own. The equality tests (`tests/simulator/one-spec-read.test.ts`, `board-*`) protect the answers.
- No file goes over 250 lines.
