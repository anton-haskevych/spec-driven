# Phase 6 preflight: Git's answers are kept

## Findings that change the plan

1. **A killed Git would be kept as "no" for good.** `core/run.ts:64` (`exitCode ?? 1`). The phase names three places that turn "unknown" into "no". This is the fourth, and the worst.
2. **"Adds none" from a cut clone can be wrong.** `technical.md` keeps it for good. Only from a whole clone.
3. **The order of evidence in `inHead` asks `containment(head, head)`** (`plan/merge-proof.ts:142`) to learn whether this clone has the head. Kept, it would tell every other clone that it has it too, and the fetch of the PR would never happen. `hasCommit` answers that, and nobody keeps it.
4. **A retry with kept answers only would call every missing commit a question nobody asked.** Unknown isn't kept, so the retry has to know what this settle heard, also what may not go into the hub (a "no" from a cut clone).
5. **Another "no" can overwrite a "yes".** Two settles of two versions, one with an older main. The store never replaces an answer that holds for good.
6. **Main's tip is the hub's, and this clone may lack it.** Today `origin/main` of the clone is asked. A tip that is missing is brought once, while judging.
7. **A refusal of `prSyncPlan` is about one spec and stops all.** It can be left out inside the plan, without more writes. Only `invalid` has to be written again spec by spec.

## Who owns what

| Piece | Owns |
|---|---|
| `plan/git-answer-rules.ts` | Pure: the questions, and how long an answer holds |
| `plan/git-answer-store.ts` | `git_answers`: find and keep |
| `plan/git-answers.ts` | One set per settle with two readers. `asking` looks in this settle, then in the hub, then asks Git. `kept` never asks. Each reader is made for one spec and is told why something is unknown: missing, failed, not asked |
| `plan/merge-proof.ts` | Turns answers into `MergeEvidence`, and alone may fetch a PR. `KeptEvidence` is a type of its own |
| `plan/write-by-spec.ts` | One write for many specs, apart when it is invalid |
| `sync/settle.ts` | Makes the set, gives `asking` to the judges and `kept` to the writes, and says how it ended |

`gitMergeEvidence` stays for the commands with its memory of one process, built from the same answers without a store.

## Amendments

1. `core/run.ts`: a Git that was killed ends with 137.
2. `MergeEvidence.addsNoCode` answers yes, no or unknown. Only "yes" counts.
3. `holdOf(question, answer, { main, isCut })` → "for good", "while main stays" or nothing. Only full ids. From a cut clone only "yes" and the paths.
4. Whether the clone is cut is asked after each answer that it matters for, and not once: a fetch can cut it meanwhile.
5. `ownCommitPaths` gets `--no-replace-objects`, and for this question the two options are written out as Git's defaults, so no person's settings decide what all clones share.
6. `owedMerges`, `unrecordedPrs` take the evidence per spec, so an unknown has an owner. The plans of a write are made per spec and put together.
7. Before a write of older merges its plan runs once on the confirmed board with `asking`. When nothing follows, the board isn't visited.
8. `SettleEnding` gets `unsure` (spec → why) and `skipped` (specs that were claimed or had unsent changes when it was published). Any unsure spec ends the settle as failed. Only a missing commit: "waits".
9. `publishLive` asks origin once before the first try, and each try compares with the hub through `watchMain`. Same for `--finish`.
10. Both halves take the same set. That is part of phase 3, and can't be split: 6.2 and 6.5 speak of every question of the settle. Phase 3 keeps the five minutes, the older merges and the cases.

## Tests

| Task | Test |
|---|---|
| 6.1, 6.2 | `one-settle.test.ts`: the board moves in each of four tries, and Git is asked as often as without it. A task that appears gets no credit, its spec is unsure, and the next settle credits it |
| 6.3 | `live-publication.test.ts`: main moves in the hub during the push → nothing written, origin asked once |
| 6.5 | `one-settle.test.ts`: each command of Git fails in turn, and nothing is kept or released. Runner: a killed child isn't 1 |
| 6.6 | `one-settle.test.ts`: one spec with an invalid document, one refused, one fine |
| 6.7 | The counts of a quiet settle fall to what is missing. A second hub connection finds the answers |
| 6.8 | `simulator/kept-answers.test.ts`: random histories, a whole and a cut clone, main moves, Git fails at random. What the store says is what the whole history says |

## Defaults applied

Answers are saved one by one, because one write costs less than a tenth of a Git. Message of a write for several specs: `record: what GitHub shows about N specs`.

## Forks for you

None.
