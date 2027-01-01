---
date: 2026-12-31
wave: 2
lens: craft
slug: names-tests-and-what-goes
brief: product-brief.md
---

# Recon — names, tests and what goes

*Source of record — do not edit. Distilled into the spec by `/spec create`.*

Paths are relative to `skills/spec/tools/`. Three read-only explorers. *Checked* was opened by the lead. The rest comes from one explorer.

## Correction to wave 1
Wave 1 reports that the real settle port has no test. One exists: `tests/board-round.ts:55-58` runs it on a real repository for `tests/board-inputs.git.test.ts`. Real Git tests are not part of `verify`, so nothing that runs each time covers it. (Checked)

## New pieces and their exemplars

| Piece | Place and exemplar | Note |
|---|---|---|
| Marks of what is due | A store in its domain folder, like `sessions/closings.ts`. Its `revision` keeps a late delete from removing a newer mark (checked, `:90-102`) | `sessions/phase-folders.ts` shows the other shape: `asked_at > coalesce(done_at, 0)` (checked) |
| Rules for what is due | Pure, like `pr/pull-event-rules.ts` and `record/event-rules.ts`. Timing in `sync/rules.ts` | `mergeWaits` and `awaitsRelease` sit in files a rule may not load. Move them or pass in their results |
| Worker | `sync/look-main.ts --settle` exists. A new entry would follow `sync/sender-main.ts` | |
| Facts per merge commit | A table of its own fits older versions better | `release_checks` is written with `INSERT OR REPLACE` and a fixed column list, so 2.140 would empty a new column (checked, `sync/release-observe.ts:80`) |
| History in memory | `workspaces/history.ts` (`parentsIn`, `reachable`) | It is async. `MergeEvidence` is synchronous |
| Time limit of a job | The crew tick: `Bun.spawn` with `timeout` and an awaited end (checked, `commands/crew/background-ticks.ts:81`) | A settle is detached and can outlive whoever started it |
| Notice | `plan/upkeep-notice.ts` or `workspaces/kept-folders.ts` | `upkeep-result` compares with the last text of its kind, so it can't take a second writer |

**Registration.** A table: `SCHEMA`, `TableName`, `TABLES` with `comesBackFrom`, the store row in `runtime-boundaries.test.ts`, the state table in AGENTS.md. An entry: `knip.jsonc`, `REQUIRED` in `runtime/package/candidate.ts`, the list in `codex-recovery-assets.test.ts`. An event kind: `EVENT_KINDS`. Remote calls that move: the exact numbers in `lint/exceptions.json`.

**Idioms.** `xIn(db)` inside a transaction, `xOf(hub)` outside. Due checks end in `Due`. Tables are plural, times end in `_at`. Lease names are plain words and the key. Comments say why, in full sentences.

## Fixtures

| Test | Reuse | Create |
|---|---|---|
| Nothing changed, no Git | `asked` and `during` of `tests/many-folders.ts`, exemplar `tests/simulator/one-search.test.ts` | A board with merged work, `tests/many-merges.ts` beside it |
| Only its spec and the waiters are due | `settle-live.test.ts` (producer and waiter), `merge-proof.test.ts:90-112` | — |
| A large backlog costs a bounded number of processes | The small and large comparison of `one-search.test.ts:34-43` | The same new fixture |
| A failed settle leaves its work due | `fakeRecord` switches, `processes().kill`, a dead lease as in `persons-computer.ts:113` | — |
| The ref moves while planning | `racerBeforeNextPush` with `landFromAnotherMachine` | It fires once, so it has to re-arm |
| An older version writes beside a newer one | Raw SQL as in `hub-old-workers.test.ts` | Its cases |
| A job over its limit stops and says so | `coordinate-crews.test.ts:61-72`, injected spawn or clock | — |

- Cost tests go in `tests/simulator/`, because `verify` always runs those (checked, `scripts/phase-tests.ts:59`). The whole folder has 3 seconds.
- **A test that passes for nothing:** `withCommits` answers "no origin" (checked, `tests/committed-tree.ts:16`). `recordSeenPrs` then returns at once and a "0 questions" test is green. Assert that the work was done once before counting.
- **`fake-history.ts` gives wrong answers here:** any `merge-base` between related commits answers code 0, so `--is-ancestor` says "yes" for siblings (checked, `:28-31`). A missing commit answers "no" and not "unknown". Names of refs are not resolved.
- The settle port is private in `keep-current.ts`, and `recordSeenPrs` makes its own record port. It needs a seam before any of these tests.

## What pays

- One history answer for `sync/live-policy.ts:40` from `core/contains-commit.ts`. One line.
- One evidence object for both halves of a settle.
- `snapshot` for the merge proofs and PR sightings: two processes in place of one per document.
- Gathering before the write in `recordSeenPrs`, `boardUpkeep` and `coverPublishedSpec`. The evidence is already a parameter. What nobody gathered must read as "unknown", and then "unchanged" doesn't clear a mark.

## What can go
- The settle start after every read of the PRs, once "something is due" starts it. Release runs and the ten-minute rule need a start of their own.
- The early exit for an `at` that was seen (`sync/release-observe.ts:57`), when due specs run in batches.
- `releaseProblem`, or it becomes the place where a stopped job says so. The column stays for 2.140.
- Perhaps `recordOlderMerges`, which `owedMerges` seems to cover. Not proven.
- Not yet: the memo of PR #224, as long as a board load compares everything.

## Don't extract
- A general lease loop or job runner. The copies differ in meaning.
- The five detached starters, unless one process per computer replaces them.
- The other inline ancestry checks. Some treat "unknown" in their own way.
- `landOnRef` and `writeRecord`. Change what the plans receive, not the retry.

## Decisions for create
1. Where the marks live and their shape, and how they are rebuilt after damage. An empty table must not read as "nothing is due".
2. What gives time-dependent work its turn: release runs, the ten-minute rule.
3. Whether a slow full check stays as a safety net, and how often.
4. Whether a board load keeps its own full comparison.
5. Who stops a job that runs too long, and where that is said.
6. The settle lease: the old name keeps 2.140.1 out and ties us to 30 minutes.
7. Whether the background starters stay, or leave a mark for one process.
8. What a bounded backlog means in the test: a fixed number, or the same for a small and a large one.
