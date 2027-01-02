# Phase 2: persona council on the plan (2027-01-01)

Scope: which process may start a background job, a new hub table, and how the job says it ended. The risk is a job that starts again and again after a crash, or work that nobody looks at again. Council: Robert C. Martin (the whole use case, layers, who owns what), Leslie Lamport (interleavings, crashes), Kent Beck (tests that are green and wrong, clean code), Linus Torvalds (needless parts, cost, maintainability).
Inputs: the recon and preflight notes beside this file. Opinions only. What is adopted was checked in the code.

## Verdicts

| Question | Martin | Lamport | Beck | Torvalds |
|---|---|---|---|---|
| Whole design | fits | fits | fits | right idea, too many parts |
| One start for one read of the PRs is missing | yes | yes | yes, by time | yes |
| The turn goes from the starter to the process | keep | keep, it is safe | keep | drop |
| `docs_tip` out of the stamp | yes | yes | yes | yes |

## Adopted

| What changes in the plan and where | Why |
|---|---|
| `judged_projects.started_for`: the read of the PRs somebody started a settle for. Starting needs a newer one, and sets it in the transaction that finds work | All four. A settle that dies, or whose own write moves the board, would be started again by each reader in turn |
| **No hand-over.** Amendments 4 and 5 go. The starter looks in the same transaction whether somebody settles, and the process takes the lease itself, as today. This replaces `technical.md` → *Who starts it* | Torvalds. The hand-over was there because 8 readers started 8 processes. `started_for` prevents that, and a starter that holds nothing can't block anything. Lamport showed that the hand-over is safe, not that it is needed once this mark exists. Two processes of two reads still meet at the lease |
| `isSettleable` stays in front of the start | Beck, Lamport. Otherwise a process starts that leaves at once |
| A manual release is a kind of its own in `Route`. Only it and a gate wait for a person | Martin, Lamport, Beck. `held` also covers paths and files that are missing |
| `nextRead` is worked out for every exit after the settings, from the stored checks when nobody could observe. Older merges count | Martin, Lamport, Torvalds |
| Amendment 8 goes | Torvalds. One settle for each read, so only an older version can have used it, and then `nextRead` covers it |
| No "clock that went back", no `judged_at` | Lamport, Torvalds. `prs_at` never falls (`pr/seen-pulls.ts:86`) |
| Times count from the read a settle judged by, so the next one comes with the first read five minutes later. That is five minutes where somebody waits and up to seven with background looks only, which read every two minutes | Lamport, Martin: say it openly |
| `recordSeenPrs` reports all three writes and the guard's refusal | Beck, Torvalds |
| The first test also has readers one after another: the process died, it moved the board, the start threw. Then CI only, a PR, a document, main, a claim | All four. Eight readers at once pass through the lease alone |
| `settle-live.test.ts` returns the real ending | Beck |

## Not adopted, and why

- **Write the row with the retry time when the turn is taken** (Beck): a settle that died would wait five minutes, and the phase says the next round.
- **Leave out the four endings** (Martin): the board asks for them in task 2.6.
- **Three minutes** (Torvalds): a failed one is tried again after five, says task 2.4.
- **A retry time of its own file `rules.ts`** (Martin): one line, and it stands with the row it is for.
- **A skipped spec that was free again before the end** (Lamport): covered by the five minutes. Phase 6 has to count it before they go. Goes to the ledger.

## Forks for you

None.
