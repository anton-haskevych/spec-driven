# Phase 6 recon: what a settle asks Git, and what its writes ask again

Paths are relative to `skills/spec/tools/`. Two read-only explorers (one ran Git on cut clones) and a read of every file named here.

## The seam

- `look-main.ts --settle` → `Upkeep.settle` (`sync/keep-current.ts:158`) → `settle` (`sync/settle.ts:34`) → `recordSeenPrs` (`plan/record-seen-prs.ts:24`), then `settleLive` (`sync/settle-live.ts:59`).
- Each half builds its own `gitMergeEvidence`, so unproven work is asked twice. `gitAncestry` keeps nothing.
- Four writes run their plan again at each of five tries (`core/land-on-ref.ts:44`): `mergeProofPlan` (twice), `prSyncPlan`, `recordOlderMerges`, `publishLive`. The first three ask local Git inside, and `inHead` may even fetch a PR. `publishLive` asks `ls-remote` at each try.
- Evidence ids on the boards here: 7,348 of 7,412 are full. The rest are asked each time and never kept.

## What Git really does (2.54, tried on full and cut clones)

- "Is A in B": "yes" is never wrong. **"No" is wrong with exit 1 in a cut clone**, also when both commits are there. A missing commit is 128.
- "Paths of merge A": fails safely with 128 when A is the cut commit. Every exit 0 was right.
- "Adds no code" (`git log A --not head main`): **wrong both ways with exit 0 in a cut clone.** A cut commit lists its whole tree, and files from before the cut get lost. In a full clone it only shrinks when main moves. So "none" holds for good, and "some" until main moves.
- `git replace` and the user's `diff.relative` and `diff.renames` change that last answer. It lacks the options that prevent it.
- `git fetch --depth` makes a full clone a cut one, at any moment.
- **A Git that something else killed looks like "no".** `Bun.spawnSync` gives no exit code then, and `core/run.ts:64` makes it 1.
- `merge-base --is-ancestor X X` says "yes" only when this clone has X. That is a fact about a clone, not about commits.

## How a batch is refused

- One spec alone: `prSyncPlan` refuses for everybody (unknown layout, no PR group, changed since), and `invalid` from validation. `conflict` can't happen here.
- Whole board: unreadable layout, older plugin, guard, offline, policy changed.
- The order proofs, then sightings, then proofs: one refused proof stops all sightings (`record-seen-prs.ts:34`), and a refused older merge stops all releases (`settle-live.ts:75`).
- A lane with a sighting of its own in the round its final PR merged makes two ops for one document, which is `invalid` each time. There is no test. Splitting isolates it to its spec.

## Reuse

`contains` (`core/contains-commit.ts`), `watchMain` (`mainline/main-moved.ts`), `judged-projects.ts` as the exemplar of a store, `manyMerges` and `fakeHistory`. `racerBeforeNextPush` can arm itself again from inside.

## Testing

- First test: a task whose commit is in the PR appears between judging and writing. Expected: no credit for it, and its spec is unsure. Today the plan asks Git and credits it. `bun test ./skills/spec/tools/tests/simulator/one-settle.test.ts`.
- Missing: a race in `manyMerges`, a `log` in `fakeHistory`, a clone that is cut.
- `hub/schema.ts` has 245 lines.
- `SettleEnding` is pinned with `toEqual` in `one-settle.test.ts`. Nothing shipped reads `end`.
