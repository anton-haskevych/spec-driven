# Phase 3 preflight: the check asks Git only what is new

## Findings that change the plan

1. **The second way of proving can't simply go.** `plan/seen-prs.ts:75` loses a merge that only it finds. Fix that first, with its own test, then remove `sync/older-merges.ts`.
2. **"Waits for a person" isn't safe to read from the text.** `settle-live.ts:85-90` keeps the first reason. When to look again has to come from every merge, not from `why`.
3. **A day after "finished" would bury four things**: a missing commit, a "no" from a cut clone, a spec that was claimed meanwhile, and a question that GitHub didn't answer.
4. **Releases keep the five minutes until phase 4.** They change without telling us, and their own clock is that phase.
5. **The growing pause of a failure needs "since when" per spec.** One time for the project would let a commit that is missing for weeks slow down every new failure. Phase 7 stores that per spec. Until then: failed → 5 minutes, missing → an hour. No new column.

## Who owns what

| Piece | Owns |
|---|---|
| `sync/settle-ending.ts` | `again`: the next read, five minutes, an hour. Absent: a day. `soonest` takes the earliest of several |
| `sync/settle-live.ts` | Says it for releases, one merge at a time |
| `sync/settle.ts` | Says it for what Git left open, and puts the halves together |
| `sync/judged-projects.ts` | Turns it into a time, and alone knows which specs the stamp already had as claimed |
| `plan/git-answers.ts` | Tells its reader when an answer came from a cut clone |

## Amendments

1. `withReplacedMerges` compares group and number.
2. `olderMerges`, `recordOlderMerges` and their wiring go. Only merges on a phase are observed.
3. `SettleEnding.nextRead` becomes `again`. `failed()` sets five minutes.
4. A merge is decided when its release is settled, a person has to release it, or its paths are known to be none. Otherwise: no row yet or merged within the hour → next read. Older → five minutes. Paths that Git couldn't read are Git's doubt and not a release.
5. Doubts: failed or not asked → failed, as today. Missing or from a cut clone → an hour, also behind every other ending.
6. `SettleEnding.passedOver`: the specs that were claimed or had unsent changes at any try of the publication. `stampOf` gives the blocked specs of that moment beside the stamp. `noteJudged`: one that the stamp didn't have → the next read.
7. Main's documents come from the hub that the settle holds (`mainDocuments(git, hub, project, tip)`). A quiet settle then starts no process at all.
8. `SETTLE_RULES` stays 1: no verdict changes, and the table hasn't shipped.

## Tests

| Task | Test |
|---|---|
| 3.1, 3.5 | `one-settle.test.ts`: quiet is `{}`. Then one more merge: the same counts as on a board that has only that one |
| 3.3 | The hole, through `recordSeenPrs`. A PR that GitHub's lists no longer have is proven and released by a settle |
| 3.4, 3.7, 3.8, 3.10 | A new file, `simulator/next-settle.test.ts`: rounds that start a settle only when one is due. One case for each cause, and after each the board says what follows |
| 3.6 | `one-settle.test.ts`: main moves → a few questions. Nothing moves → none |
| 3b.1 | `simulator/same-board.test.ts`: two boards with the same story, one forgets Git's answers before each settle. After each step they are the same |
| 3.9 | `one-settle.test.ts`: 10 and 1,000 |

`settle-start.test.ts` keeps the pauses. Each is broken on purpose once.

## Defaults applied

Missing commit: an hour. Failed: five minutes, constant until phase 7. 

## Forks for you

None.
