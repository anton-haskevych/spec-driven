# Phase 1: persona council on the plan (2026-12-29)

Scope: shared state between processes in SQLite, a freshness rule with many callers, Git history questions, a counting test. Council: Kyle Kingsbury (interleavings, dead holders), Linus Torvalds (simplicity, what Git really does; code smells, clean code), a Fowler/Martin principal (coherence of the whole use case; layers, clean architecture, maintainability), a Beck/Feathers test designer (whether the test can fail). Standing questions as named there.
Inputs: the recon and preflight notes beside this file. All four reported. Opinions only.

## Verdicts
| Question | Kingsbury | Torvalds | Principal | Tests |
|---|---|---|---|---|
| Design | fits, fix five interleavings | fits, delete two mechanisms | fits, starts still refused on remembered facts | fits, the test doesn't prove it yet |
| Period for the turns | keep | keep | keep | keep |
| `gitAncestry` stays | yes | yes | yes | – |

## Adopted
| What changes in the plan and where | Why |
|---|---|
| Item 1: `readNow: "nothing" \| "own" \| "all"`, required in `loadBoardInputs` and `lookAtFolders`. It says what is read, not who asks. `plan show`, previews and crews read nothing at once, display boards their own folder. Part of the observer's join key | Torvalds, principal, tests: a default would turn a start into a look silently |
| `firstLook` of `crew launch` reads all folders of its spec | Principal: a remembered unknown would refuse an explicit launch before the fresh check |
| A tick held by an unknown folder asks for another try (`tick-crew.ts`, `retry`) | Kingsbury, principal: checked at `coordinate-crews.ts:57`, a quiet crew never ticks again otherwise |
| Item 5: no waiting. A folder nobody ever read, while another look reads it, is unknown for this one look | Torvalds against waiting. With `retry` a crew comes back by itself |
| Item 4: after taking turns a folder is dropped when its row changed since this look read it. No comparison of clocks | Kingsbury: a later look stores a later time, and `files.at > now` would read it again |
| Item 3: turns are ordered by the later of read and failed | Kingsbury: two broken folders would take every turn |
| Item 4: a turn lasts 30 s. `processGone` frees it earlier | Kingsbury, principal |
| Item 6: a folder without a good read gets a row with empty `head`, `main` and `merge_base`. `counts.unreadable` comes from the unknown state | Kingsbury, principal |
| Item 7: no lease for looks at all. A look removes only rows it saw and that are not listed. Only changed rows are written | Torvalds: a wrongly removed row costs one more read and never means clean. Replaces "keep the lease for removing" in `technical.md` |
| Item 8: one command for both directions, `git rev-list --topo-order --parents <heads> <old>...<new>`. Prune keeps `--no-replace-objects`, and any failure means "not on main" | Torvalds tried it, principal |
| `--local` reads the memory, takes no turns and writes nothing | Kingsbury, principal: `local-progress.ts` promises that |
| Every folder is read once at its commit, also without own commits. `evenWhenMerged` goes | Mine, while applying the above: one rule instead of three |
| First test: absolute numbers, sync and async Git, clock moved past a minute, one status held open, one folder that always times out, an edit that a start sees and a look may miss, and an edit that shows within its turn | Tests, Kingsbury, Torvalds |
| `workspace-scope.test.ts` says `readNow: "all"`. The history fake in `board-folder-look.test.ts` gets a small graph. Real Git: main forward and back, and a missing commit in prune | Tests |

## Not adopted, and why
- **Read a never-read folder yourself while another look does** (Torvalds): cold looks of six crews would each read all folders. Unknown for one look costs nothing.
- **Let holds from remembered unknowns through to the second look** (principal): each try would make a folder and a claim first. `retry` solves the stall.
- **`remembered` / `own-fresh` / `fresh`** (principal): same three cases, other words.
- **Give the turn back when the board can't be put together** (principal): it ends after 30 s.
