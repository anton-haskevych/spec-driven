# Phase 2: persona council on the plan (2026-12-31)

Scope: a Git move of somebody's branch inside placement, one rule asked by four readers, and a cloud start. The risk is a lost commit or a worker that can't go on. Council: Robert C. Martin (layers, coherence of the whole use case), Linus Torvalds (Git semantics, smells), Kent Beck (tests, clean code, maintainability), a SpaceX flight-software engineer (failure and recovery, printed lines).
Inputs: recon and preflight beside this file, technical §1 to §3. Torvalds probed Git in a throwaway repository. Nobody ran the plugin.

## Verdicts
All four: the design fits. `H` as first parent, the fast-forward move, asking twice and the rule in `pr/after-merge.ts` stay.

## Adopted
| What changes in the plan | Why |
|---|---|
| `restart-merged.ts` holds the decisions over small ports (`missingMerge`, `contains`, `fetchShipped`, and one that builds and moves) | Martin, Beck. Behind one port the fast table would test its own fake |
| The own claim is waived only when the branch may restart and lacks the merge | Martin. A claimed lane must not move under its worker |
| A delivery gap stops only the groups in `gap.groups` and the merged shared branch | Martin, Torvalds. `previousDelivery` leaves ship-alone groups out, and they would get today's dead end. Technical §3 said the whole spec and is corrected |
| Head and merge commit come from the same stored answer. A missing one means no restart | Torvalds. A wrong head merges cleanly and drops a later file or brings a deleted one back |
| First test: the PR has two commits, main deletes a file of the second, `HEAD^1` is the old tip, only the later file differs from main, and a second placement changes nothing | Torvalds, Beck, Martin. "Every commit is in the log" says nothing about files |
| Later commits are `J..H` without merges | Torvalds. A branch that had merged main counted 3 instead of 1 |
| Every result of the move but "moved" becomes the new kind, named `merge-missing` | Torvalds |
| `offline` from `addTree` goes through `fetchPublished` and `bringForward` again before a restart | Beck |
| The lines say to claim first, then merge or commit. A worker before its claim hears the same | SpaceX. Its claim compares HEAD with the launch, so a merge before it would end in a refusal |
| A cloud start whose folder couldn't restart is refused before the claim as a problem of its folder, with the placement's line | SpaceX. A plain refusal would hold it back after one failed read of main |
| The refusal of a local start for missing code also names the placement's line | SpaceX. The overseer would only read "bring in the default branch" |
| The answer after a merge is a function beside `hasMerge`, not a Git port | Martin |
| `core/merge-commits.ts` with `joinHistories` and `mergeInto` | Martin |
| Simulator: as Beck describes, with its own oracle that doesn't ask `pullOf`, and one directed story | Beck |

## Not adopted
- **Leave out the line about a merge that this computer doesn't know from the claim** (SpaceX 5): the claim says to place again, and that line then says to wait. One answer less to keep.
- **"Change nothing and hand off" when a prerequisite's merge is missing** (SpaceX 2): that refusal exists for every worker whose main moved. It isn't about a merged branch.

Dropped with Beck: the fast test for the two moved commits. It would pin the words of `commit-tree`, and the real Git tests see the result.
