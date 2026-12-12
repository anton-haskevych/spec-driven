# Phase 2d · Recheck cleanup after a slow preview

## Findings that change the plan

1. `trees/prune.ts:51–56` reads sessions before ancestry and PR checks finish. A parked session can appear during that wait. `commands/trees.ts:49` checks writer compatibility alone.
2. `trees/prune-rules.ts:40–55` discards the commit used for eligibility. `trees/prune.ts:76–89` removes by path and deletes by branch name. A new clean commit can still be unpushed.
3. `tests/trees-prune.git.test.ts:98–114` checks an incompatible marker or qualified claim. A late ordinary claim passes that check. The file has 235 lines. Keep the real Git regression there and test other transitions with fake runners.

## Clean Code

| Rule | Verdict | Consequence |
|---|---|---|
| Names, functions, arguments, comments | Bites | Name both effects in the applyPrune callback. Keep the reason for each refusal. |
| Data, errors, boundaries | Bites | PruneCandidate carries the tested head. Keep the existing refusal value. |
| Tests and simple design | Bites | Change a real tree while the existing asynchronous runner answers. |
| Classes | Inert | |

## Clean Architecture

| Rule | Verdict | Consequence |
|---|---|---|
| Direction, layers, policy, data | Bites | Keep pruneCandidates pure. Read live state through the existing command dependencies. |
| Edge adapters, cohesion, coupling, organization | Bites | Reuse treeOccupant and the existing session reader in the tree package. |
| Tests | Bites | The real Git allowlist at tests/real-git-allowlist.test.ts:32–56 stays unchanged. |

## SOLID

| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | Callers own live observations. The operator still controls whether to apply. |
| OCP | Bites | Leave the callback usable for future coordinated ownership. |
| LSP | Inert | |
| ISP | Bites | Pass a candidate and the pending action. |
| DIP | Bites | Reuse the injected Runner and Git ports. |

## Domain model

| Rule | Verdict | Consequence |
|---|---|---|
| Language, identity, values, invariants | Bites | A merged head belongs to one worktree and branch at preview time. |
| Aggregate, repository, factories, service | Bites | Reuse gitAt and the shared claim directory across linked checkouts. |
| Context, shared kernel, translation, wire | Bites | Reject unknown claim evidence through legacyWriterRefusal. |
| Specification and assertions | Bites | Assert the surviving ref and checkout after refusal. |
| Cross-aggregate updates and events | Inert | |

## Amendments

1. Keep the preview head and recheck identity, sessions and claims before removal.
2. Check the branch again before deletion and preserve the existing stop-on-refusal behavior.

## Defaults applied

Keep Git's normal dirty and checked-out branch protections. The checks are point-in-time only. Coordinated mixed writes remain disabled.

## Forks

None.
