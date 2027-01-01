# Phase 3 preflight: new work in a merged group (2026-12-31)

## Findings that change the plan

1. **The end needs only the PR's number.** §4 wants it found as `seen-prs.ts:65` does: number, base, head and merge commit. That check guarded credit in `mergeProofs`. Once the commit alone decides, `onDefault(mergedSha)` guards it, and a PR merges once. So `mergedAt(number)` is enough.
2. **`unpushed` goes lost with `closedBefore`** (`delivery-history.ts:152`). A task whose commit isn't sent must still get no proof.
3. **`phaseShipped` can't replace the document test in `read-landed-work.ts:106`.** A lane copy of a final PR without `delivery` answers "unknown" (`:51`), so a finished spec would hang on deleted lane branches. Only "owed" means new work there.
4. **Work without code sits on `feat/<spec>`, where a spec with named groups has no group** (`pr/groups.ts:145`, `pr/phase-place.ts:31`). With "no PR" for a branch that has its merge, `points.ts` `noPr` asks "say where this work goes". Today it says "on main". 17 of the 25 phases in the design are of this kind.
5. **"Place the phase again" is wrong for a crew's shared branch** (`pr/after-merge.ts:31`). `next-pr.ts:30` has to ask that rule's first question.
6. `pr open` holds GitHub's exact end (`ended.closedAt`) also when the hub never saw the PR. Its own reading has to win there.

## Canon against the change

- **One home for the rule (house §8).** `shipment` decides. Callers pass what they know and compare nothing.
- **Dependencies in the signature (§11).** `shipment` stays pure. It takes `PrHistory`, the documents with `mergedAt(number)`. A bare array no longer compiles, so nobody forgets the end.
- **Policy and detail.** Plans get the times through `RecordReadPort`, next to `shared()`. `plan/` opens no hub itself. `plan/ops` may not read one (`bunfig.toml`), and doesn't: it decides with evidence.
- **Boy-scout deletion.** The `endedAt` plumbing of the proof goes in the same change: `MergedPr`, `OwedMerge`, `owedMerges`, `proofsOf`, `settle-live`. `PrObserved.endedAt` stays for `endedBeforeCut`.
- **Guards.** `runtime-boundaries` and `import/no-cycle` see the new import `record/read.ts` → `pr/seen-pulls.ts`. The simulator never asks for a merged group's stage, so it is blind here. The fast tests carry it.

## Amended plan

**Unit 1, the proof takes late ticks (3.6).** `mergeProofs` credits done, sent tasks whose commit is in the head. Delete the end from the proof path. Tests: `merge-proof.test.ts:74,104` turn around, unsent stays without credit. Pin in `release-credit.test.ts`: ticked in time, commit not in the head, "owed" with evidence, merged on the board.

**Unit 2, without a proof time decides (3.1).** New `plan/pr-history.ts`: `PrHistory { docs; mergedAt(number) }`, `prHistory(docs, mergedAt?)`, `isTickedAfter(task, doc, history)`. Exact time first, else only a later day. In `shipment`, after the membership and only without evidence: a waiting task that is ticked after the end and names the document's branch makes it "owed". `taskBranch` goes to `docs/task-evidence.ts`, `joined-activity` uses it. `PlanSource.history(spec, observed?)` is built in `planSourceOf`, which gets the times lazily from the port (`mergeTimes()`, one query in `pr/seen-pulls.ts`). `close/plan.ts` passes them too. All readers of the recon list take it. `unprovenShipped` uses the same comparison.

**Unit 3, landed work (3.3).** In `phaseCommits` a merged group is shipped unless `shipment` says "owed". The shared branch's own document keeps its answer. New fast test.

**Unit 4, `pr open` (3.2, 3.5).** History with the end of GitHub's answer. "Place the phase again", or `crew continue` for the shared branch, with `provenIn`. Real Git case: named group, #1 without delivery, same day, a late tick that #1 carried. Check title, body, delivery of #2, and that the carried one stays merged.

**Unit 5, closing (3.4).** `prOf` answers with `pullOf` about the folder's HEAD. `mergedHeadOf(branch)` is a fact of its own. A branch without a group that has its merge and no code of its own asks nothing.

**Unit 6, guides (3.5).** `handoff.md`, `pr-moment.md`.

## Defaults applied

- A tick exactly at the end counts as after it.
- `mergeTimes` is part of `RecordReadPort`, not a new argument of five readers.
- `continue.ts` and `previous-delivery.ts` keep passing documents: evidence decides there.

## Forks for you

None.
