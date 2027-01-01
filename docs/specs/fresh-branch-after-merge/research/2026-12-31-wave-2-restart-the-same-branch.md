---
date: 2026-12-31
wave: 2
lens: implementation
slug: restart-the-same-branch
brief: product-brief.md
---

# Recon Wave 2 — restart-the-same-branch

*Source of record — do not edit. Distilled into the spec by `/spec create`.*

Paths are under `skills/spec/tools/`. Question: can a branch whose PR merged keep its name and start again at main? "Join" is the commit with main's files and two parents, main and the merged PR's head.

## Verified
**Probes** (throwaway repositories, squash merge, later edit of the same line on main)

| Case | Result |
|---|---|
| Join made twice with main's commit date and a fixed author | The same commit, so two computers can't compete |
| A commit made after the merge, then the join merged in | No conflict. Both are kept, and the next PR lists only the later file |
| Fast-forward to the join with an untracked file | Moves, the file stays |
| Fast-forward with an unsaved edit in a changed file | Git refuses, the edit stays |

**One project's board and remote, 2026-12-31**
- 736 PR documents are merged. 566 of them have no `delivery`.
- The repository keeps branches after a merge, and the five affected branches looked up are all still on origin. So the join is the usual case, and plain main the rare one.

**Three readers stop work by branch name, and none looks at Git history**
- The claim (`commands/claim-branch.ts:17`), automatic sending (`sync/why-commits-wait.ts:14`) and cloud workers (`commands/crew/in-its-name.ts:20`) share `pullOf`. The last two share `whyCommitsStay` too (`publish/branch-rules.ts:18`).
- `SeenPull` has no merge commit, base or fork (`pr/seen-pulls.ts:72`).
- `gitAncestry` says "no" when the commit isn't in the clone (`plan/git-ancestry.ts:5`). `localHeads` says "unknown" (`plan/merge-proof.ts:102`).

**A finished phase can read as merged by mistake**
- `shipment` answers "shipped" for a merged document that has no `delivery` when nobody passes evidence (`plan/delivery-history.ts:53`). `phaseStage` passes none (`plan/phase-stage.ts:37`).
- So new work in such a group shows as merged once it is ticked. Live marks need `merges` on the phase and stay right.

**Placement**
- A folder's holder is checked before and after the fetch, and `stay` covers unsaved edits, the caller's own claim and a starting worker (`trees/place.ts:115-124`).
- Nothing looks at commits made after a merge.
- `groupBase` tells a lane from a branch that starts at main (`pr/groups.ts:134`).

## Reported, not opened
- `pr open` accepts a second PR on a board plan with `delivery`. Without it, it can answer "PR #1 carried everything". A plan in files is always refused (`pr/actions/next-pr.ts:22-29`).
- Phases without code need no PR with `docs: main`. `publish-docs` has no merged check.
- `close/points.ts:95` asks whether later code should get a new PR, also in normal work.
- `crew/read-landed-work.ts:120` and `crew/ended-work.ts:27` read a merged group as landed.
- The board row shows "#1 merged" until PR #2 exists (`board/flight-pr.ts:70`).
- A crew brief passes on only lines that begin with four known texts (`launch/place-for-launch.ts:29`).
- An unpushed join counts as an unsent commit of an ended session (`claims/release-rules.ts:35`).
- Older versions go on saying "Don't commit here" on a restarted branch, and they can fast-forward to a join.

## Reuse
- `joinRelease` with its content rule. `fastForward` for the move, since a join descends from the merged head.
- `shared.pulls.lists` for merge commit, base and fork. `loadPlaceWorld` already has it.
- `nextPrProblem`'s test, "HEAD contains the merge commit", as the meaning of "goes on".
- `stay`, `treeHolder`, `keepFolder`, `freshnessLine`.

## When a branch doesn't restart
PR closed without a merge · another PR open on it · a lane or the final PR in spec-branch mode (`crew continue` does that) · a fork's PR · merged into another branch than main · it already contains the merge.

## Lock check
Seam, reuse, blast radius and tests are located. Nothing left forces a guess. These choices are for create:
1. Commits made after the merge: merge the join in, or leave them and tell the agent. The probe supports merging.
2. A session that holds the phase while its PR merges: today its folder never moves.
3. Who pushes the join, and when.
4. The missing `delivery`: pass evidence to the stage and to `pr open`, or fill in the delivery.
5. Whether plans in files get a second PR.
