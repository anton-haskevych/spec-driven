# Phase 3: persona council on the plan (2026-12-31)

Scope: a credit rule that every board reader uses, its proof, and the next PR from a used branch. The risk is work that reads as shipped when it isn't, and the other way round. Council: Rich Hickey (facts and time apart, architecture), Kent Beck (would the tests catch it, clean code), Linus Torvalds (what Git guarantees, smells, maintainability), a release reliability engineer (stuck crews, answers that differ between computers, layers).
Inputs: the recon and preflight notes beside this file, technical §4, the phase entry. Opinions only. Beck and the release engineer each ran a probe in a temporary folder.

## Verdicts

| Question | Hickey | Beck | Torvalds | Release engineer |
|---|---|---|---|---|
| Whole design | Fits | Fits | Fits | Fits |
| `shipment` decides, callers compare nothing | Yes | Yes | Yes | Yes |
| Merge times on `RecordReadPort` | No | No | – | – |
| First test | Good start | Green today | Misses three bugs | Green today |
| `pr open` asks Git | Yes | For the refusal | Yes | Yes |

## Adopted

| What changes | Why |
|---|---|
| The first test is `plan-phase-stage.test.ts` with a named group without `delivery`: before the end, at it, after it, another branch, no exact end. The strict and board pin uses the same factories | Lanes of a final PR answer "unknown" and read "built" already (Beck, release engineer, both by probe) |
| The value is `SpecPrs { docs, mergedAt: ReadonlyMap<number, string> }`. Plans offer `specPrs(spec, observed?)` | A map is data, and "history" beside `delivery-history.ts` is muddy (Hickey, Beck, Torvalds) |
| `read-plans.ts` takes the times from the hub beside the record port. `readPlans` requires them. `planSourceOf` keeps them optional, because its callers with only a view decide nothing about shipping | The port reads the board, this is GitHub's fact (Hickey, Beck) |
| One test reads a stored PR through `readPlansAt` | Times that are wired nowhere would pass every other test (Beck) |
| The proof writer also credits a commit that holds the PR's head and adds no code to it and main | A tick records HEAD. After a restart that is the restart commit, so carried work would look new and an empty PR could open (Hickey, Torvalds). It has to contain the head, so a later commit of main alone proves nothing |
| `pr open` asks Git what is new: in HEAD, not in the merged head, not on main. Everything else keeps today's answer, which protects old rebased commits | Ticked before the merge and sent after it, the crew says "PR group ready" and `pr open` says "carried everything" (Hickey, Torvalds, release engineer) |
| `pr open` stops when the merged head can't be read, or when it holds work whose proof isn't on the board yet | `recordPr` reports an unreadable head to nobody, and #2 would take the credit (Beck, release engineer) |
| `owedMerges` also looks at a finished spec when time alone calls work of a merged PR new | It skips finished specs without `delivery`, so their late ticks would stay "built" for good (Beck, release engineer) |
| Without the exact end a tick counts as later once the document's day is over everywhere | The day is local, the tick is UTC. An evening tick before the merge would look new (release engineer) |
| Closing asks about the tip of the shared branch for a lane, and about HEAD otherwise | `gather.ts:42` asks for the PR of the shared branch (Torvalds) |
| `merge-proof.test.ts:74` loses its variants of the end, `release-credit.test.ts:185` gains the stage, `origin-seen.test.ts` pins `prOf` | `close-gather` fakes `prOf` (Beck) |

## Not adopted, and why

- **One old task without a commit still stops PR #2** (Hickey). The design says so on purpose: nothing can prove that #1 carried it.
- **Credit a tick after #2 opened to #1** (Torvalds). The commit is in #2's head too, so the phase reads merged once #2 merges. Task 3.6 asks for the proof before #2 takes over.
- **Keep the warning about a PR that merged into another branch** (Hickey). The design's cases say that it doesn't count as merged. An open PR into another branch still gets the warning.
- **Times as a required argument of `planSourceOf`** (Hickey, release engineer). Required one level up, where Git is at hand.
- **Board readers ask Git for work ticked before the merge and sent after it** (raised and declined by Torvalds himself). It reads "merged" until #2 opens.
