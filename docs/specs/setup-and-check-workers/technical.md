# Setup and Check Workers — Technical

Paths are under `skills/spec/tools/` unless they start with another folder. Ground truth: [probes and council](research/2026-12-30-wave-0-probes-and-council.md), [recon](research/2026-12-30-wave-1-lanes-cloud-lifecycle-versions.md), [craft](research/2026-12-30-craft-names-fixtures-extraction.md). Names of new functions are proposals.

## Who runs a kind

A `Record<WorkKind, …>` in `core/work-kind.ts`, so a new kind fails to compile. It holds the table in [design](design.md#who-runs-what). One function answers for a phase and also knows "no kind".

These ask it instead of `code`: `commands/crew/start-check.ts:91`, `crew/pick.ts:121`, `crew/verify-start.ts:68`, `canContinue` in `commands/crew/tick-selection.ts:219`, `commands/crew/before-start.ts:40`. `StartFacts` gains the kind, so a change between picking and starting is noticed.

`code` keeps its meaning wherever the question is "does it ship". Leave those alone.

## Where a phase works

One lookup beside `pr/lane.ts`: a phase and its layout give branch, folder, base branch and key.

| | Code | Setup and check |
|---|---|---|
| Branch | as today | `work/<spec>/<phase>` |
| Folder | as today | `<spec>-work-<phase>` |
| Base | as today | `finalPr.head` when the spec has a shared branch, else the default branch |
| Key for picks | as today | `<spec>#<phase>` |

- `prGroups` and `specLayout().groups` never contain these. About 35 files read groups, and most decide what ships. Four delivery tests failed when they were in there.
- Don't write the branch into `edges.pr`. The board, `phase set` and cycle checks read it, and four tests failed.
- `trees/naming.ts` reads the spec from `work/<spec>/<phase>`. It is never a shared branch, so `sharedBranchSpec` stays undefined.
- Readers: `board/tree-target.ts`, `trees/place.ts`, `crew/pick.ts` (`workKey`, `independent`), `commands/crew/start-check.ts`, `crew/verify-start.ts`, `commands/crew/cloud-steps.ts` (`cloudLane`), `context/pick-up.ts` (`documentsOf`), `context/worker-startup.ts`, `crew/workspace-overlap.ts`, `trees/prune-rules.ts` (`finishedWork`).
- `trees place` reads the plan from the default branch (`_ledger/gotcha-trees-place-reads-pr-group-from-base.md`).
- An existing hand-off folder wins over the lookup.
- A folder is finished when its phase is done and its documents are on main. `whyFolderStays` still keeps one with files that exist nowhere else.

## What leaves

`deliverPhase` (`crew/deliver-lane.ts`) takes the path that `shipAlone` has: doctor, `publishDocs`, then push the branch. It returns the paths of `pathsOutsideSpecDocs` that the branch has beyond its base, for the report. `finish` does the same for a local worker, and `no-pr-group` ("say where this work goes") is no open point for these branches.

`publishDocs` sends every changed file under `docs/specs/`. That stays.

With `docs: branch` there is no board, so nothing changes there.

## Tries

`attemptsWithoutProgress` (`crew/attempts.ts`) learns whether the phase ships. For one that doesn't, progress is a newly finished task, and an attempt counts also when its commits can't be read. The kind comes from the worker's `launch.work`. A row without it counts as today.

## The worker's text

- `references/without-code.md`: note each outside change before making it (`phase note`: what, where, how to check it), and look first after a break. It has room (2,343 characters).
- `references/worker.md:17`: what the phase names is authorised. A `Gate:` task, a merge, a deploy the phase doesn't name and anything beyond the phase still park. Rewrite in place, because every added sentence pushes packs out (`_ledger/gotcha-skill-text-over-30k-becomes-a-preview.md`).
- `phase note` replaces the phase's one note, so the worker keeps what still counts.

## Launch

`launch execute <spec> <phase>` asks `crewsOfChat(...).directs`. When the asker directs a crew of this clone that covers the spec, and the kind table lets a crew run the phase, it prints the hint and opens nothing. A crew on the spec comes before the board's crew (`crewOn`). A deferred start that is replayed asks again. Everybody else: as today.

## Cloud evidence

```text
What the staging page shows

The price list loads and shows March.

Spec-Evidence: 1a.2 the page shows March, although April was imported on 2026-12-29
Co-Authored-By: <provider attribution>
```

- Several lines are allowed, one task each. The id ends at the first space.
- Read in `crew/read-cloud-branch.ts` and `crew/rules/cloud-report.ts`. It counts towards "done" like `Spec-Task`.
- `Spec-Task` on such a phase, or `Spec-Evidence` on a code phase, is a problem that names the right note.
- Only for tasks of the worker's own phase, and only while the phase still has the kind in `launch.work`.
- The crew ticks with `--evidence "<text> · cloud worker, <day>, commit <sha7>"`. The day makes it evidence for `hasEvidence`. The full commit form stays reserved for code (`plan/ops/tick.ts`).
- `record-tick.ts` and `ops/tick.ts` keep their rules.
- Landing goes to the phase's own branch, then *What leaves*.

`cloud-worker.md` becomes the shared rules. Its build part moves to a file of its own, and work without code gets a short one. `cloudBrief` adds the one that fits, without `principles.md` for work without code. New files are listed in `runtime/package/candidate.ts`. Lines to move: 3, 26-35, 50, 76-82, 109-111, 129, 144, 146, and `cloud-brief.ts:50,139`.

`whyHere` (`commands/crew/cloud-filling.ts`) keeps setup here with a reason. A named launch or move goes.

## Older versions

No change to `SCHEMA` or `WRITER`. `launch` is JSON on the worker's row. An older overseer refuses these phases. If its tick meets such a cloud worker, it lands the commits on the phase's own branch and then waits, because it can't tick. A newer tick goes on from there.

## Measured

2026-12-30 at `273c3e921`, real Git and a fake cloud. A rough version of about 30 lines took a check and a setup phase from start to finish, unblocked the next phase, brought the note to main and kept an extra file on the branch. Not tried: a real cloud machine, a restart after an outside change, a base other than main for these branches.

## Neighbor

`saves-and-starts-never-get-stuck` plans changes in `crew/required-code.ts` and `publish/`. Whoever comes second adapts.
