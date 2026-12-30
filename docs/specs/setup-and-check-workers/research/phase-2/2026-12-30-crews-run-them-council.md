# Phase 2: what the challenge changed (2026-12-30)

Four fresh readers, each with a lens: the whole use case, landing and lost work, rules and tests, the words agents read. All four found the design sound. Paths are under `skills/spec/tools/`.

## Adopted

| Change to the plan | Why, checked in the code |
|---|---|
| "No folder" alone doesn't count as landed. No folder and no local branch does | `trees/remove-trees.ts` deletes the branch after the folder. A folder removed by hand leaves the branch with its commits |
| A done phase whose claim is still held is `unknown`, nobody starts for it | A claim goes back only once origin has the session's commits (`sync/give-back.ts`), also from another computer. Replaces reading `closings` |
| When only the branch tip is missing, wait while the sender still has the folder on its list | `crew/settle-ended.ts` puts it there in the same tick that would offer a worker |
| A read of origin that failed is `unknown`, never "not there" | `trees/own-tree-facts.ts` answers for prune, where both keep the folder |
| Own places are looked at before both early returns of `unlandedWork` | `crew/read-landed-work.ts`: without a shared branch it returned nothing |
| Every reader of `missing` learns `finish`: `awaitsMergeBack`, `outcome`, `unlandedReason` | otherwise nobody is offered |
| The finishing worker gets the existing job `handoff` | `context/execute-job.ts` gave it `merge-back.md`, whose command refuses a `work/` branch |
| "finished" is said from the done tasks, also while the work is still being sent | an end is told once (`commands/crew/tick-crew.ts`) |
| A crew of one spec doesn't finish while a phase that a worker could do is ready | `crew-board.ts` asks `finishIfDone` before it picks, and open setup is no obligation in `crew/completion.ts` |
| Start check and `verifyStart` ask as "named" | only the picker knows who began by itself. `claim take` comes through `verifyStart` |
| The start check knows the cloud from `--cloud` and from a saved move | `movesNow` never asks `whyHere` |
| The release line names the launch only for kinds that run | an ask can wait for a release too |
| `docs: branch` skips the documents half | `publish-docs` refuses there |
| Released heads don't count as the phase's own documents | after a squash the old lane commits are on no branch |
| The simulator's own `stayOf` asks the table | `tests/simulator/filling-choices.ts` |

## Not adopted

- **`publishedHandoffs` for setup and checks**: it needs `on origin/<branch>` evidence, which work without code doesn't have.
- **`Read before it starts` for release checks**: somebody names them, so somebody read them. Only the comment changes.
- **Changing `merge-back.md`**: the finishing worker doesn't get it any more.
