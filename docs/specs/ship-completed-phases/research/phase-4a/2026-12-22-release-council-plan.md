# Phase 4a: persona council on the plan (2026-12-22)

Scope: one request driven across a scheduler tick, a PR opener, GitHub and a second machine, with a hold that must always end. Council: Martin Kleppmann (ordering, crashes, two machines, maintainability), Robert C. Martin (the whole path, layers, names), a site reliability engineer (what a stuck session reads, smells), Kent Beck (tests, order of commits, clean code). Inputs: the recon and preflight notes beside this file. Opinions only.

## Verdicts

| Question | Kleppmann | Martin | SRE | Beck |
|---|---|---|---|---|
| Whole design | Keep, four corrections | Fits, four corrections | Fits, five corrections | Keep, four changes |
| `crew release` as its own action | Yes | Yes | Yes | Yes |
| First test | Too weak alone | Too weak alone | Too weak alone | Too weak alone |

## Adopted

| What changes | Why |
|---|---|
| `sealed.head` never moves. A tip counts as the sealed one when the sitter's saved pushes link it back to the seal. **Amends contract 4**, which moved the head in one direct write | Kleppmann, Beck. The entry is queued before the push, so a push that dies would seal a commit nobody has. Entries can also land in another order |
| `pr open` under a seal requires HEAD, origin's branch and the accepted head to be the same, then neither pushes nor asks the push gate. Draft-to-ready does the same. Claiming the PR doesn't push either | All four. `pushBranch` asks the gate even with nothing to push, so every sealed release would have been refused |
| `unfinishedFinal` lets the sitter start once there is a seal | Martin |
| The rule looks at the PR first. Merged, closed or open wins over any difference in tip or contents | Martin, Kleppmann |
| While `pr-default` is claimed or its worker runs, neither the tick nor `--stop` ends or drops anything. Without a sitter, only a successful lookup that finds no PR allows it | Martin, Kleppmann, SRE. The sitter can be inside `gh pr create` |
| The opener reads request id and seal again right before create. It alone may drop the seal while it runs, because it knows nothing was sent | Kleppmann |
| Each blocker says why: `writer`, `unfinished`, `unmerged`, `question`. Only the middle two go to `finish` | Beck, SRE |
| When a phase in `finish` can't start, the step names what it waits for and asks | SRE. Otherwise everything waits silently |
| At most one seal per pass, and the pass ends when a step repeats or a write fails | Beck, Martin, SRE |
| An open PR without a sitter that isn't green and held gets its launch line again, with the sitter's last words | SRE |
| Review changes on the final PR go to its sitter, in the tick, the guide and the board's row. Once per review: its commit is still the PR's head, plus the receipt | SRE |
| `continueOwned` answers `published`, `nothing-left` or `held`. It reads the run file again, since the tick rewrites it | Martin, Kleppmann |
| A request on a paused run is refused and names `crew resume` | Martin |
| `delivery.ts` leaves only the final group and its lanes to the release | SRE. Ship-alone PRs go on |
| Compare head and phases only, never `base` | Martin. Main moves all the time |
| `--explain` becomes `--attribute` | Martin. It writes |
| Adoption returns first in `startSpecBranch` | Kleppmann. Later steps refuse after a recorded merge |
| No "since when" for GitHub | SRE. Nothing stores it |
| Commits follow behavior: ask, wait, finish and stop; seal and open; PR states and waits; merge and continue; replay and docs | Beck |
| Real Git only for: the whole path with a takeover, a branch that moves between seal and create, a stale sitter. Everything else is a table or a fast tick | Beck |

## Not adopted, and why

- **Wait out the create's time limit after the claim is gone** (Kleppmann). The claim is released by the same session after its command returned, or settled once its process ended. A successful lookup afterwards is enough, and no clock is needed.
- **`--stop` later than the first commit** (order in my plan). Beck is right: it comes with the hold.
