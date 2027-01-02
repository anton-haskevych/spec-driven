# Phase 5 recon: what a board load asks about merges, and who acts on it

Paths are relative to `skills/spec/tools/`. Two read-only explorers and a read of every file named here. No tests were run.

## The seam

- A command → `loadBoardBase` (`board/load.ts:129`) → `readShared` (`sync/shared.ts:45`) → `projectInputs` (`:182`) → `gitAncestry` and `gitMergeEvidence` (`:190`) → `unrecordedPrs` (`plan/seen-prs.ts:64`) → `prDocs` and `owedMerges`.
- `owedMerges` has one reader: `mergeWaitLine` (`crew/release-check.ts:64`), printed by `crew tick` only. Nothing starts or is blocked by it. A changed line is news for the overseer (`crew/rules/heard.ts:46`).
- `prDocs` is read by the lanes, cards, focus and `joinedActivity`. It needs Git only for `staleForDoc` (`plan/pr-sync.ts:82`): the document of a spec branch of its own, a merged PR, and then only when the cut time can't say it. Both writers of a cut save that time (`commands/crew/spec-branch.ts:61`, `continue.ts:162`). "No" errs towards "this old PR still belongs here", as it does today when a commit is missing.
- The same lines run for `--local` and the published status, where there are no PR rows and the result is thrown away.
- On hub reads the fetch of a PR's head is started and blocked (`core/local-git.ts:3`), so it never brings anything.

## When an answer isn't kept

- Nobody asked yet, Git failed, this clone lacks a commit, or a cut clone said "no".
- An answer about an older main needs the link "old main is in new main", and only an asking reader makes one. So after main moved, "on main" and added code are open until the next settle.
- The board's `base.sha` can be ahead of the hub's main (`mainline/newest-main.ts:10`). Answers belong to the hub's main, which is the one a settle judged by.
- A row can have today's stamp though the settle failed: `noteJudged` saves it either way (`sync/judged-projects.ts:62`). Nothing in the row says so yet.

## Commands that ask (6.4)

`gitMergeEvidence` asks about `refs/remotes/origin/<main>`, a name, so what reads main can't be kept (`plan/git-answer-rules.ts:23`). Main can move under it when it fetches (`plan/merge-evidence.ts:30`). Users: `pr/actions/open.ts:108`, `next-pr.ts:35`, `commands/crew/continue.ts:140,182`, `plan/pr-sync-send.ts:37`, `trees/place-system.ts:65`, `crew/read-release-situation.ts:127`. `localHeads` (`plan/previous-delivery.ts:50`, `crew/completion.ts:109`, `commands/crew/crew-board.ts:132`) and `gitAncestry` ask each time. None has a hub in scope. `continue` and `pr-sync-send` ask inside the retry of a write.

`trees/own-tree-facts.ts` asks whether a folder's head is on main. That isn't about a merge, and a row for each folder and each main would pile up.

## Reuse

`answersInHub`, `keptEvidence`, `inHub` (no Git), `projectHere`, `seenIn` in `judged-projects.ts`, `manyFolders` with its exact Git counts.

## Testing estimate

- First test: in `tests/simulator/one-search.test.ts`, a board of `manyFolders` with merged PRs on it starts the same Git processes as one without. Today each merge adds `merge-base`. `manyFolders` has no PRs, so it needs them as an option. `manyMerges` can't be loaded: it has no worktrees and no spec files.
- The line: `tests/release-schedule.test.ts:88` passes `owedMerges` by hand. What decides is which merges the board hands over, so test that function with a real hub.
- A merged PR that shows at once: `tests/board-round.ts:73` has it, without a branch of its own.
- Near 250 lines: `board/load.ts` 244, `tests/board-inputs.git.test.ts` 245, `tests/release-schedule.test.ts` 227.
