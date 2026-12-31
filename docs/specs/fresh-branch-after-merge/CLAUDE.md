---
created: 2026-12-31T15:45:13-08:00
updated: 2026-12-31T15:45:13-08:00
status: prep
area: [tools, skills]
domain: [spec-workflow, trees]
scope: [bugfix]
---

# Fresh Branch After Merge Spec — prep stage

Reconnaissance in progress. See `product-brief.md` for the business intent and
`research/` for verified codebase findings. `/spec create fresh-branch-after-merge` writes the spec
body once recon is locked, and finalizes this metadata.

## For the plan

Checked 2026-12-31 on 2.139.1, by reading code, session transcripts and one project's board. Nothing was reproduced in a test yet.

- **Cause.** `placeOf` (`pr/phase-place.ts:20`) picks the branch from the plan alone. `aboutTheBranch` (`commands/claim-branch.ts:18`) learns from the hub's `pulls` that the PR is merged, and says "place the phase again". The same inputs give the same branch.
- **One place.** `trees/place.ts` and `board/tree-target.ts` both get the branch from `placeOf`. Not checked: cloud starts and `crew continue`, which name branches elsewhere.
- **Reach.** In that project 25 open phases of 10 active specs would be put on a merged branch today: 17 without code, 8 with code, most of those in a PR group that already merged. Matched by branch name, so roughly right.
- **History.** Since 2026-12-25 sessions of 8 specs got the warning. Five are confirmed stuck: four stopped and one could not save its notes. Others carried on and finished.
- **2.138.0 doesn't cover it.** It gave `setup` and `check` phases their own branch. The four older stuck phases have no work kind, and the newest is `design`. Both still go to `feat/<spec>`.
- **Limit from `setup-and-check-workers/design.md:24`.** Design and ask phases stay on the shared branch so that the next code phase finds the draft. Keep that while the branch is alive.
- **Texts that disagree.** The claim says "place the phase again", `references/tools/worktrees.md:39` says "stop", and `pr/actions/next-pr.ts` lets a merged branch carry a next PR.
- **Turned down before.** `ship-completed-phases` phase 4 rejected refusing every merged shared branch, because a second PR from it is allowed. This spec moves the work and refuses nothing.
- **Idea, not agreed.** Use `work/<spec>/<phase>` cut from main, as setup and check phases do.
- **Unknown.** What a code phase in a merged PR group should get: a new branch in the same group, or a new group. What happens to unsaved or unmerged work in the old folder. What to do when the stored PR state is out of date.
