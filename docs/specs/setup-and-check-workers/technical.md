# Setup and Check Workers — Technical

Paths are under `skills/spec/tools/` unless they start with another folder. Ground truth: [probes and council](research/2026-12-30-wave-0-probes-and-council.md), [recon](research/2026-12-30-wave-1-lanes-cloud-lifecycle-versions.md), [craft](research/2026-12-30-craft-names-fixtures-extraction.md). Names of new functions are proposals.

## Who runs a kind

`ready/who-runs.ts`, pure: a `Record<WorkKind, { here; cloud }>` with `itself`, `named` or `never`, so a new kind fails to compile. It has no column for shipping, because `code` answers that. `crew/` imports `ready/` already, so every caller can reach it. The kind comes from `phaseWork`, which moves from `plan/phase-stage.ts` to `core/work-kind.ts` and replaces its copy in `plan/revision/reasons.ts:13`. It already says "no kind" for `code: false` alone, and `code` for an old code phase.

One function there answers for a phase, a place (here or cloud) and how the start came about: by itself, named, or going on after a break. It knows `cloud: false` and `waitsForRelease` (named only). **Going on counts as named** on this computer, because nobody could have begun it otherwise. The cloud is always asked as "by itself": a setup phase that was finished there and got a new task would else go there with nobody naming it. The limit of two tries still holds, and after a break work goes on where it was. The same file words the reason, with the crew's `--spec` prefix passed in. `start-check.ts` and `not-offered.ts` print the same sentence from two copies today.

These ask it instead of `code`: `commands/crew/start-check.ts:91`, `crew/pick.ts:121`, `crew/verify-start.ts:68`, `canContinue` in `commands/crew/tick-selection.ts:219`, `commands/crew/before-start.ts:40`, `ready/release-graph.ts:36`. `StartFacts` gains the kind, so a change between picking and starting is noticed. The rule stays out of `selectWork`, which is long already.

**The cloud stays closed at first.** `whyHere` (`commands/crew/cloud-filling.ts:60`) and `cloudPhaseObjection` (`crew/cloud-brief.ts:78`) never ask the kind, so a crew with cloud room would send a check there as soon as the picker offers it, one release before its evidence can come home. Both ask the function from phase 2 on, and the cloud column says `never` for setup and check until phase 7 changes it to what [design](design.md#who-runs-what) shows.

`releaseFollowUps` (`crew/release-check.ts`) prints the line for a phase that waited for a release. It speaks for every spec in scope and leaves out phases that a worker has.

`code` keeps its meaning wherever the question is "does it ship". Leave those alone.

## Where a phase works

`specLayout` (`pr/groups.ts`) stays the one answer to "which branch, which base" (`oversee-one-spec/ledger/principle-one-spec-layout.md`). It gets a field beside `groups`, as `ungrouped` is one: the places of setup and check phases by phase id. `placeOf` in `pr/phase-place.ts` reads a phase's place from the layout, for code from its group: branch and folder (`TreeName`), base (`GroupBase`) and the phases that share it.

| | Code | Setup and check |
|---|---|---|
| Branch | as today | `work/<spec>/<phase>` |
| Folder | as today | `<spec>-work-<phase>` |
| Base | as today | the default branch when the phase waits for a merge or deployment, else `finalPr.head` when the spec has a shared branch, else the default branch |
| Phases that share it | the PR group's | only itself |

- `prGroups` and `specLayout().groups` never contain these, because most of their readers decide what ships. Tried and failed.
- Don't write the branch into `edges.pr`. The board, `phase set` and cycle checks read it. Tried and failed.
- The phases that share a place matter as much as its name. `board/tree-target.ts:27` and `trees/place.ts` (`groupPhases`) collect every phase with the same `edges.pr`, also `undefined`, and `findTree` falls back to a folder any of them holds. With a new name alone, a second check lands in the first one's folder. A code phase's list leaves these phases out.
- `workKey` gets `<spec>#work/<phase>`. `<spec>#<phase>` would equal the key of a PR group named like a phase.
- `independent` (`crew/pick.ts:153`) says no to two phases of one spec with a shared branch or without a branch. New rule: a phase with a place of its own runs beside any phase of its spec, in both layouts, unless they share files. Between code phases nothing changes. A crew of one spec doesn't finish while a phase that a worker could do is ready, also one that has to be named (`hasWorkForCrew` in `crew/work-left.ts`), or it would end before its last setup phase and refuse the launch that its own release line names.
- `commands/crew/start-check.ts:163` compares a babysitter's claim with `edges.pr ?? "default"`, so the final PR's babysitter would hold every setup and check phase. A phase with a place of its own is held only by a claim on itself.
- `trees/naming.ts` reads the spec from `work/<spec>/<phase>`. It is never a shared branch, so `sharedBranchSpec` stays undefined.
- Readers: `claims/rules.ts`, `board/lanes.ts` (a row that is ready only in another folder), `board/tree-target.ts`, `trees/place.ts`, `crew/pick.ts` (`workKey`, `independent`), `commands/crew/start-check.ts`, `crew/verify-start.ts`, `commands/crew/cloud-steps.ts` (`cloudLane`), `context/pick-up.ts` (`documentsOf`), `context/worker-startup.ts`, `crew/workspace-overlap.ts`, `trees/prune-rules.ts`, `crew/read-landed-work.ts` (*What leaves*). In `crew/plan-inspection.ts` "ships" stays "no code". One test asks the board, `trees place`, the picker and the worker's startup for the same setup phase and expects one place. Phase 2 adds the start check, which refuses before it gets there until then.
- `plan/tidy-holders.ts:36` fetches only `feat/<spec>*` to see who still changes spec documents. It has to see `work/<spec>/*` too.
- `trees place` reads the plan from the default branch (`_ledger/gotcha-trees-place-reads-pr-group-from-base.md`).
- A phase begun in the spec's folder goes on in its own. Nothing records the old folder: `board/joined-activity.ts` knows only commit evidence, and a hand-off gives the claim back. Its note says what stayed.
- A folder without commits or edits of its own moves to its current base at every start. `bringForward` only knows the folder's own branch on origin, and calls one that was never pushed current. Without this, a check that waited for a merge is refused by `missingCode`, and again after the base got it. `followBase` (`trees/freshness.ts`) does it after `bringForward`. "Nothing of its own" is read from the branch's reflog (`ledger/decision-own-work-is-read-from-the-reflog.md`). A folder with work of its own stays and is told that its base went on.
- `claim take` refuses a phase that is in progress in another folder. The phase's own folder is exempt (`claims/rules.ts`), or a phase begun in the spec's folder could never go on.
- A shared branch that origin no longer has means the default branch.
- A folder goes when its phase is done, its documents are on main and its tip is on origin. `finishedWork` only brings it into view. `pruneCandidates` also wants evidence (in main, a merged PR, a lane in the shared branch), and a `work/` branch has none of these, so it needs a case of its own there. `whyFolderStays` still keeps one with files that exist nowhere else.
- The base is main when code this phase `needs` sits in an open PR (`per-group`, or a group that ships alone), and nothing notices. `missingCode` looks only at `needs-merged`. The start isn't blocked. The brief names the needed phases whose commits the folder lacks and the branch that has them, and the worker looks at that branch. `phaseCommits` and `reachedOn` in `crew/read-landed-work.ts` with `hasLanded` answer it for the folder's head, and count a squash-merged producer as present. `destinationOf` names the branch. When it can't be read, the brief says so.

## What leaves

There are two ends. A phase ends well in both when its documents are on main and its branch tip is on origin.

**Here** the worker runs `finish`. A `work/` branch is a branch and no lane there (`close/gather.ts`), so `sendArgs` picks `publish-docs`, and the branch is pushed as every other. `no-pr-group` ("say where this work goes") is no open point for these branches. The overseer hears `endLine` (`crew/ended-work.ts`), so the finish line with what was seen and the leftovers is made there, from the board's evidence and the branch.

**In the cloud** the crew's tick runs `deliverPhase` (`crew/deliver-lane.ts`), its only caller. It asks `placeOf` before it calls `bringLaneBack`. That one doesn't know the branch: with a shared branch it answers "is not a lane" and the phase waits forever (`plan/lane-delivery.ts:90`). The steps are those of `shipAlone`: doctor, `publishDocs`, then push the branch. They move to a function named for what it does, `publishDocsThenPush`, which both use.

**A worker that dies between its last tick and `finish`.** `read-landed-work.ts:111` calls every phase without code shipped, so today the crew says "all work on origin", the documents stay here and dependents start. For a phase with a place of its own, landed means the rule above. `pendingSpecDocs` answers the first half. `unlandedWork` looks only at the phases of the final PR and gets these too. What hasn't landed is offered again as a merge-back is today, for one worker that only finishes, because it may find unsaved edits that somebody has to read. Phases that need it wait meanwhile. Once the folder and its local branch are gone, it has landed: cleanup takes both, and a folder that somebody removed by hand leaves the branch. While a session has the claim, or the sender still has the folder on its list, nobody can tell yet and nobody starts (`ledger/decision-a-held-claim-means-not-arrived.md`). An uncommitted document counts as missing. `crew/own-place-landed.ts` decides it. That worker gets the job `handoff`, never `merge-back.md`.

**Leftovers** are the paths of the branch's own commits without merges, `ownCommitPaths` (`workspaces/changes.ts`) without main, the shared branch and the released heads, through `pathsOutsideSpecDocs`. A comparison with the commit it was cut from would blame the worker for everything a merge brought, and every cloud start merges.

`publishDocs` sends every changed file under `docs/specs/`. That stays.

With `docs: branch` there is no board, so nothing changes there.

## Tries

Every launch saves the work kind in `LaunchFacts` (`launch.work`, written in `crew/launch-ports.ts` and by the cloud launch). Phase 2 does this, because phase 3 reads it. The comment there, "No rule looks inside", changes.

`attemptsWithoutProgress` (`crew/attempts.ts`) learns whether the phase ships. For one that doesn't, progress is a task whose `doneAt` is not before the worker's `madeAt`. The board writes `doneAt` with every tick (`plan/ops/tick.ts`). `measure` (`crew/worker-ports.ts`) reads the tasks when a worker ends (`foundInPlan` in `crew/finished-work.ts`) and saves these in a field of their own in `Closing`, `doneSinceLaunch`, so `doneTasks` keeps its meaning for older versions. A task that an older try had done already doesn't count either, because a worker that was woken again keeps its `madeAt`. Today the first try is compared with nothing, so a task finished before it buys a third try. A plan in files has no times: a task that the try before didn't have done is progress, and a commit is none, because it can be the note. A try whose commits or tasks can't be read counts as one without progress. Code and a row without `launch.work` count as today, so code whose commits can't be read says nothing. A try that ended with a question about its phase isn't counted (`ledger/decision-a-question-is-no-failed-try.md`).

The stop line is made in `commands/crew/no-progress.ts`. For setup and checks it carries the note. A crew of one spec doesn't stay open for a stopped phase, so the tick that ends it says the line once more, with `crew start` before the launch. A background tick leaves that end to the overseer's own tick.

## The worker's text

- `references/without-code.md`: note each outside change before making it (`phase note`: what, where, how to check it), and look first after a break. When looking doesn't settle it, park. A check says which version it looked at. It has room.
- `references/phases.md` *Work kinds* says who runs each kind and that `cloud: false` keeps one here, because that is where an author picks the kind.
- `references/worker.md:17`: what the phase names is authorised. A `Gate:` task, a merge, a deploy the phase doesn't name and anything beyond the phase still park. Rewrite in place, because every added sentence pushes packs out (`_ledger/gotcha-skill-text-over-30k-becomes-a-preview.md`).
- `phase note` replaces the phase's one note, so the worker keeps what still counts. `handoff.md` says the same, because its shape has no place for an outside change.
- The brief says when somebody worked on the phase before and ended (`wasBegunBefore` in `crew/rules/crews.ts`), because without a note nothing else tells the next worker. Not to one that only finishes.

## Launch

`launch execute <spec> <phase>` asks whose crew the phase is with the rule `crew launch` has: `crewFor` in `crew/project-crews.ts`, the spec's own crew unless it is finished, else the board's. When the asker is that crew's overseer and a crew may run the phase, it prints the hint and opens nothing (`commands/crew/lead-back.ts`). Another rule could name a command that then refuses, so the spec also has to be in the crew's scope and offered to its person. For a paused crew the line says how it goes on. A deferred start that is replayed asks again, and the hint ends it: kept as waiting, it would open a window once the crew is gone. Everybody else: as today.

## Cloud evidence

```text
What the staging page shows

The price list loads and shows March, although April was imported on 2026-12-29.

Spec-Evidence: 1a.2
Co-Authored-By: <provider attribution>
```

- The note holds one task id and nothing else, one task per commit. What was seen is the commit's text, which `words()` in `cloud-report.ts` already reads. Prose in the note broke when tried in real Git: a wrapped line makes Git read no note of that commit at all, `Spec-State` included, and an indented one is reported as "doesn't count there".
- A commit without text is sent back. The crew adds the day itself, and a day alone passes `hasEvidence`, so nothing later would notice.
- Read in `crew/read-cloud-branch.ts` and `crew/rules/cloud-report.ts`. It counts towards "done" like `Spec-Task`.
- `Spec-Task` on such a phase, or `Spec-Evidence` on a code phase, is a problem that names the right note.
- The newest commit that names a task wins, because here the text is the evidence. `finishedTasks` keeps the first today. One that comes after the tick changes nothing on the board, and the overseer is shown its text.
- Only for tasks of the worker's own phase, and only while the phase still has the kind in `launch.work`.
- `changedKind` compares the kind before the branch lands, before each tick and before delivery. Until the overseer sets the kind back or brings the worker back, nothing of it moves. Its evidence then goes into the hand-off note.
- A question (`Spec-State: parked`) carries no evidence, because its text is the question. A later note that counts settles earlier mistakes about the same task.
- Text that begins like a commit gets `Seen: ` in front (`ledger/gotcha-evidence-that-begins-like-a-commit.md`).
- The text becomes one line before the tick, because evidence is shown inside a task's line.
- The crew ticks with `--evidence "<text> · cloud worker, <day>, commit <sha7>"`. The day makes it evidence for `hasEvidence`. The full commit form stays reserved for code (`plan/ops/tick.ts`).
- `record-tick.ts` and `ops/tick.ts` keep their rules.
- Landing goes to the phase's own branch, then *What leaves*.

`cloud-worker.md` becomes the shared rules. Its build part (*Build* and what else speaks of tests, reviews and commits of code) moves to `cloud-worker-code.md`, and work without code gets a short `cloud-worker-without-code.md`. `cloudBrief` adds the one that fits, without `principles.md` for work without code. New files are listed in `runtime/package/candidate.ts`. The whole brief of a code worker was compared line by line before and after the split, once: only the order and a few words changed. Tests keep what each kind must and must not be told.

In the cloud the note before an outside change is a commit, and it is pushed before the change is made. A commit that dies with the machine tells nobody. Before the note the worker looks whether its branch on origin is still where it pushed it, because a launch that was closed isn't stopped and its branch may be gone. The hand-off note of such a worker keeps every text that is no evidence (`noted` in `cloud-report.ts`), or a later "still here" would hide the change. A cloud worker that was told to stop counts as somebody before (`wasBegunBefore`).

Phase 7 opens the cloud column: checks go by themselves, setup when named. `whyHere` gives the reason why a setup phase stays.

## Older versions

No change to `SCHEMA` or `WRITER`. `launch` is JSON on the worker's row. An older overseer refuses these phases. If its tick meets such a cloud worker, it lands the commits on the phase's own branch and then waits, because it can't tick. A newer tick goes on from there.

## Measured

2026-12-30 at `273c3e921`, real Git and a fake cloud. A rough version of about 30 lines took a check and a setup phase from start to finish, unblocked the next phase, brought the note to main and kept an extra file on the branch. A real cloud machine was looked at the same day ([result](research/2026-12-30-phase-5-look-at-a-cloud-machine.md)): text and note arrive as written. Not tried: a restart after an outside change, a base other than main for these branches.

## Neighbor

`saves-and-starts-never-get-stuck` plans changes in `crew/required-code.ts` and `publish/`. Whoever comes second adapts.
