# Fresh Branch After Merge — Design

## Problem

The branch of a phase is a formula of its spec and PR group. Once that branch's PR has merged, a session is still placed there. The claim then says "Don't commit here: place the phase again", and placing again gives the same branch. The session stops and asks Anton. See the [brief](product-brief.md).

Since 2026-12-25 sessions of eight specs got that warning. Five are confirmed stuck. On one project's board 25 open phases of 10 active specs would meet it on 2026-12-31: 17 without code, 8 with code. Matched by branch name, so roughly right.

## What changes

A branch whose PR merged keeps its name and starts again from main. "Merged" stops meaning "a PR with this name merged once" and means "this branch lacks that merge".

```
before   feat/x  ── w1 ── w2            PR #1 merged, squashed into main
                            \
restart                      C ── new work ── PR #2
                            /
main     ── … ── squash ── later
```

`C` has main's files and the branch's later commits. Both histories are its parents, so pushing it needs no force. The next PR shows only new files. Its commit list still names the old commits, because a squash never puts them on main.

## What a session sees

Placed on a merged branch, then claimed:

```
Tree: …/one-rule · feat/one-rule · existing · starts again from main after PR #1731
claim: … (no warning)
```

With two commits made after the merge:

```
Tree: …/one-rule · feat/one-rule · existing · starts again from main after PR #1731, with the 2 later commits
```

They clash with main. The folder stays as it was:

```
Tree: …/one-rule · feat/one-rule · existing
Not up to date: PR #1731 is merged, and later commits here clash with main in src/a.ts. Claim the phase, then run git merge <sha> here and settle them before any other change.
```

Unsaved edits:

```
Not up to date: PR #1731 is merged, and this folder has unsaved edits. Claim the phase, look at them, commit what belongs to this work and place the phase again. They come along.
```

Commits that wait because the PR merged while the session worked:

> PR #1731 of feat/one-rule is merged, so new commits don't go there yet. Run `spec.ts trees place <spec> <phase>` here. Your commits come along.

## Cases

| Case | What happens |
|---|---|
| Any kind of work: design, ask, no kind, code with or without a PR group | The same restart |
| Folder is gone, the branch is left here or on origin | New folder, then the same restart |
| Origin deleted the branch | The same restart. Sending creates it again |
| Branch already has the merge, by a restart or by merging main | Nothing to do and no warning |
| Another PR from the branch is open | No restart |
| PR closed without a merge | No restart |
| A fork's PR with the same name, or a merge into another branch than main | Doesn't count as merged |
| A crew's lane, or the branch its lanes meet on, also after its merge was recorded | No restart. The crew goes on with its next branch, and no line says to place again |
| A folder found because work was ticked there, on another branch | No restart |
| Another session works in the folder | Busy, as today |
| A worker that was sent and hasn't claimed yet | Its folder isn't moved |
| A crew's worker that has claimed, and its PR merges | As for any session: it places the phase again and gets the restart |
| The PR merges while a session works | Nothing moves under it. It restarts when that session places the phase again |
| This computer hasn't heard of the merge | As before the merge, without a warning either |
| Main can't be fetched, or what was fetched lacks the merge | No restart. The line says that main couldn't be read, and the claim still warns |
| Another computer restarted the branch first | The folder takes that restart from origin. It makes no second one |
| The folder can't be brought up to its own branch on origin | No restart, and today's line about it |
| Placed twice | The second time changes nothing |
| A cloud worker is started on a merged branch | Its folder here restarts first, then the restarted branch is sent and the worker starts |
| A cloud worker's PR merges while it works | As today: its branch takes no commits and the overseer hears why |
| Plan kept in files | Restarts too. `pr open` still refuses a second PR |

## New work after a merge

- A phase finished after its group's PR merged shows as built, not merged.
- `pr open` opens the next PR of that branch for it.
- Closing such a session says nothing about the old PR. While phases of the group are open, or when all its code has shipped, it asks nothing. Once finished work waits for a PR it says so, as for any group.
- A commit in the merged PR was shipped, however late somebody ticked it. That proof goes on the phase, in the background and before the next PR opens.
- Without such a proof, work that was ticked after the merge is new. The board, closing and `pr open` use the exact time of the merge. Where this computer never saw that time, only the day counts, and work of that same day shows as merged as it does today.
- When an older phase of the group has a finished task without a commit, nothing can prove that the first PR carried it. `pr open` then refuses as today and names a PR group of its own for the new work. On one project's board that is 2 of the 15 groups that still have open phases.

## Decisions

| Decision | What we chose | Rejected alternative | Why |
|----------|---------------|----------------------|-----|
| Where the work goes | The same branch, restarted | A new name such as `work/<spec>/<phase>` or `feat/<spec>-2` | Crew, cloud, close, prune and `pr open` derive the branch by one formula and refuse another. `work/` means "never ships" |
| What "merged" means | The branch lacks the merge commit | A merged PR with this branch name | `nextPrProblem` already decides by it. Only so does the warning end |
| How the branch moves | Build the commit with `mergeTree`, then `fastForward` | `git merge` in the folder, or a reset to main | A clash leaves the folder untouched. A reset drops later commits and origin refuses the push |
| Who sends it | The sender, with the session's commits | A push during placement | No new trip to GitHub, and placement stays local |
| Where the merge is read | The PR lists that placement already has | The board's PR documents | Documents miss plans in files, base and fork |
| Merge commit not in this clone | Counts as lacking | Counts as unknown, no warning | Placing fetches it, so the advice works |
| New work or old | The proof on the phase, which now takes late ticks. Without one, the exact end of the PR | The day alone. Git for every finished phase. Git in every reader for late ticks | The day misses work of the same day. Git for everything would flip at least 48 old phases, and a reader that may not fetch answers differently on each computer. All 3 late ticks with an exact time were carried by their PR |
| What `pr open` takes for new | What the branch has and neither the merged PR nor main has, by Git | The time of the tick | Work ticked before the merge and sent after it would be refused, while the crew calls it ready |
| How it ships | One PR for all three phases | The restart first, new work in a second release | Between the two, finished work on a restarted branch would show as merged and `pr open` would refuse it |
| Where the exact end comes from | The PR rows that this computer already has | A new field on the PR document | Nothing stored changes for older versions |
| A merged branch that nobody restarts | Nothing refuses it | Refuse every merged branch | Turned down in `ship-completed-phases` phase 4, because a second PR from it is allowed |

Left out: one identical restart commit on two computers, a second PR for plans in files, removing folders that were restarted and never used again (the brief leaves old places alone).
