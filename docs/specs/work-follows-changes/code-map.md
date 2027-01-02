# Code Map — Work Follows Changes

Load-bearing files this spec depends on or introduces. Paths are relative to `skills/spec/tools/`.

## Introduced by this spec

| File | Role | Phase |
|------|------|-------|
| `sync/settle.ts` | The order of the steps, with its ports from outside | 1 |
| `sync/settle-ports.ts` | Builds the real ports | 1 |
| `sync/judged-projects.ts` | The row per project: has anything moved, how the last settle ended | 2 |
| `plan/git-answer-rules.ts` | Pure: what may be kept, and how long it holds | 6 |
| `plan/git-answer-store.ts` | The table `git_answers` | 6 |
| `plan/git-answers.ts` | Kept answers first, then Git when allowed | 6 |
| `mainline/main-moved.ts` | `watchMain`: has main moved since it was read. Asks only the hub | 6a |
| `sync/settle-ending.ts` | How a settle ended and when to look again | 3 |
| `sync/stuck-specs-rules.ts` | Pure: the pauses, when a stuck spec is tried again, and when people hear of it | 7 |
| `sync/stuck-specs.ts` | Reads and tells them from `judged_projects.stuck` | 7 |
| `tests/simulator/settle-limits.test.ts` | A slow or hanging Git with a made-up clock | 7 |
| `plan/stored-answers.ts` | What is kept, read without a Git, and what may still come out of an open question | 5 |
| `board/seen-merges.ts` | Which merges a board shows and calls owed | 5 |
| `plan/answers-here.ts` | The hub's answers for a command | 5 |
| `lint/merge-questions.ts`, `lint/merge-questions.json` | Who may ask Git about commits, each with its question | 8 |
| `lint/retried-plans.ts`, `lint/retried-plans.json` | No Git in the plan of a board write, and who may | 8 |
| `tests/who-asks-git.test.ts` | Both rules on examples, and the types | 8 |
| `tests/many-merges.ts` | A made-up board with merges, of any size. `settle` runs one, `round` only when one is due, `onlyWaits` the same without a new read | 1, 3 |
| `tests/counted-answers.ts` | What Git, the board and GitHub answer there, counted | 3 |
| `tests/simulator/{one-settle,next-settle,same-board}.test.ts` | What one costs, what starts the next, and that kept answers change no board | 3 |
| `tests/merged-work.ts` | The kinds of merged work on it, each for another reason to ask | 1 |
| `tests/project-in-hub.ts` | A clone and its hub for a made-up board, shared with `tests/many-folders.ts` | 1 |

## Existing files touched

| File | Why we care | Ledger |
|------|-------------|--------|
| `sync/keep-current.ts` | Starts the settle, holds its lease | |
| `sync/look-soon.ts` | `startLook` starts the process | |
| `plan/merge-evidence.ts`, `plan/spec-evidence.ts` | Answers in the words of the rules of proof. `Kept<…>` never asks, and doubts are noted per spec | 6 |
| `plan/write-specs.ts` | One write for many specs. What the board wouldn't take is left out and named | 6 |
| `plan/record-seen-prs.ts` | The PR half | |
| `plan/merge-proof.ts` | Evidence from Git, and which merges are owed | |
| `plan/delivery-history.ts` | The rules of proof. Verdicts stay | |
| `sync/live-policy.ts`, `sync/settle-live.ts`, `sync/release-observe.ts` | The release half. Its wiring is in `sync/settle.ts` | |
| `sync/publish-live.ts`, `plan/ops/live.ts` | Writes what is live and finished | |
| `plan/live-rules.ts` | When a release counts, and when to ask again (`nextLook`) | 4 |
| `hub/schema.ts` | The new table | |
| `board/load.ts`, `plan/seen-prs.ts` | Every board load compares, from kept answers only | 5 |
| `crew/release-check.ts` | Turns an unproven merge into advice to clear a wait | |
| `record/write.ts` | The retry that runs a plan again | |
| `plan/board-upkeep.ts`, `plan/published-coverage.ts` | Gather first since phase 6a. A retry asks only the hub | |
| `tests/simulator/`, `tests/runtime-boundaries.test.ts` | Run with every `verify` | |

## External references

-
